#!/usr/bin/env python3
"""Small self-hosted server for the trainer: static files, accounts and sync."""

from __future__ import annotations

import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent
DATABASE = Path(os.environ.get("TRAINER_DATABASE", ROOT / "data" / "trainer.db")).resolve()
HOST = os.environ.get("TRAINER_HOST", "127.0.0.1")
PORT = int(os.environ.get("TRAINER_PORT", "8080"))
COOKIE_SECURE = os.environ.get("TRAINER_COOKIE_SECURE", "0") == "1"
ALLOW_REGISTRATION = os.environ.get("TRAINER_ALLOW_REGISTRATION", "1") == "1"
SESSION_SECONDS = 30 * 24 * 60 * 60
MAX_BODY = 5 * 1024 * 1024
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
STATIC_FILES = {
    "index.html", "styles.css", "srs.js", "app.js", "sync.js", "words.json", "word-frequency-index.json", "irregular-verbs.json",
    "manifest.webmanifest", "icon.svg", "DATA_SOURCES.md",
}
AUTH_ATTEMPTS: dict[str, deque[float]] = defaultdict(deque)


def db() -> sqlite3.Connection:
    connection = sqlite3.connect(DATABASE, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA journal_mode = WAL")
    return connection


def initialize_database() -> None:
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    with db() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires_at);
            CREATE TABLE IF NOT EXISTS sync_documents (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                revision INTEGER NOT NULL DEFAULT 0,
                payload TEXT NOT NULL DEFAULT '{}',
                updated_at INTEGER NOT NULL
            );
            """
        )
        connection.execute("DELETE FROM sessions WHERE expires_at < ?", (int(time.time()),))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${salt.hex()}${derived.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, n, r, p, salt, expected = encoded.split("$")
        if algorithm != "scrypt":
            return False
        actual = hashlib.scrypt(
            password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p), dklen=32
        )
        return hmac.compare_digest(actual, bytes.fromhex(expected))
    except (ValueError, TypeError):
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class TrainerHandler(BaseHTTPRequestHandler):
    server_version = "TrainerServer/1.0"

    def log_message(self, fmt: str, *args: object) -> None:
        print(f"{self.address_string()} - {fmt % args}")

    def common_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
            "connect-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        )

    def json_response(self, status: int, value: object, extra_headers: dict[str, str] | None = None) -> None:
        body = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.common_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        for name, header_value in (extra_headers or {}).items():
            self.send_header(name, header_value)
        self.end_headers()
        self.wfile.write(body)

    def read_json(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self.json_response(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Некорректный размер запроса"})
            return None
        try:
            value = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Некорректный JSON"})
            return None
        if not isinstance(value, dict):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Ожидается JSON-объект"})
            return None
        return value

    def current_user(self) -> sqlite3.Row | None:
        raw_cookie = self.headers.get("Cookie", "")
        cookie = SimpleCookie()
        try:
            cookie.load(raw_cookie)
        except Exception:
            return None
        morsel = cookie.get("trainer_session")
        if not morsel:
            return None
        now = int(time.time())
        with db() as connection:
            return connection.execute(
                """
                SELECT users.id, users.username
                FROM sessions JOIN users ON users.id = sessions.user_id
                WHERE sessions.token_hash = ? AND sessions.expires_at > ?
                """,
                (token_hash(morsel.value), now),
            ).fetchone()

    def require_user(self) -> sqlite3.Row | None:
        user = self.current_user()
        if not user:
            self.json_response(HTTPStatus.UNAUTHORIZED, {"error": "Требуется вход"})
        return user

    def mutation_origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        parsed = urlparse(origin)
        forwarded_host = self.headers.get("X-Forwarded-Host")
        host = forwarded_host or self.headers.get("Host", "")
        return parsed.netloc == host

    def auth_rate_allowed(self) -> bool:
        now = time.time()
        attempts = AUTH_ATTEMPTS[self.client_address[0]]
        while attempts and attempts[0] < now - 60:
            attempts.popleft()
        if len(attempts) >= 10:
            return False
        attempts.append(now)
        return True

    def session_cookie(self, token: str, max_age: int = SESSION_SECONDS) -> str:
        parts = [f"trainer_session={token}", "Path=/", "HttpOnly", "SameSite=Lax", f"Max-Age={max_age}"]
        if COOKIE_SECURE:
            parts.append("Secure")
        return "; ".join(parts)

    def create_session(self, user_id: int) -> str:
        token = secrets.token_urlsafe(32)
        now = int(time.time())
        with db() as connection:
            connection.execute(
                "INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                (token_hash(token), user_id, now + SESSION_SECONDS),
            )
        return token

    def do_GET(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path == "/api/health":
            self.json_response(HTTPStatus.OK, {"ok": True})
            return
        if path == "/api/account":
            user = self.current_user()
            if not user:
                self.json_response(HTTPStatus.UNAUTHORIZED, {"authenticated": False})
            else:
                self.json_response(HTTPStatus.OK, {"authenticated": True, "username": user["username"]})
            return
        if path == "/api/sync":
            user = self.require_user()
            if not user:
                return
            with db() as connection:
                row = connection.execute(
                    "SELECT revision, payload, updated_at FROM sync_documents WHERE user_id = ?", (user["id"],)
                ).fetchone()
            if not row:
                self.json_response(HTTPStatus.OK, {"revision": 0, "payload": {}, "updatedAt": 0})
            else:
                self.json_response(
                    HTTPStatus.OK,
                    {"revision": row["revision"], "payload": json.loads(row["payload"]), "updatedAt": row["updated_at"]},
                )
            return
        self.serve_static(path)

    def do_POST(self) -> None:  # noqa: N802
        if not self.mutation_origin_allowed():
            self.json_response(HTTPStatus.FORBIDDEN, {"error": "Недопустимый источник запроса"})
            return
        path = urlparse(self.path).path
        if path in {"/api/register", "/api/login"}:
            self.handle_auth(path)
            return
        if path == "/api/logout":
            raw_cookie = self.headers.get("Cookie", "")
            cookie = SimpleCookie()
            cookie.load(raw_cookie)
            if cookie.get("trainer_session"):
                with db() as connection:
                    connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(cookie["trainer_session"].value),))
            self.json_response(
                HTTPStatus.OK,
                {"ok": True},
                {"Set-Cookie": self.session_cookie("", 0)},
            )
            return
        self.json_response(HTTPStatus.NOT_FOUND, {"error": "Не найдено"})

    def do_PUT(self) -> None:  # noqa: N802
        if not self.mutation_origin_allowed():
            self.json_response(HTTPStatus.FORBIDDEN, {"error": "Недопустимый источник запроса"})
            return
        if urlparse(self.path).path != "/api/sync":
            self.json_response(HTTPStatus.NOT_FOUND, {"error": "Не найдено"})
            return
        user = self.require_user()
        if not user:
            return
        value = self.read_json()
        if value is None:
            return
        revision = value.get("revision")
        payload = value.get("payload")
        if not isinstance(revision, int) or revision < 0 or not isinstance(payload, dict):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Некорректные данные синхронизации"})
            return
        encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if len(encoded.encode()) > MAX_BODY:
            self.json_response(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Данные слишком велики"})
            return
        now = int(time.time() * 1000)
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT revision, payload, updated_at FROM sync_documents WHERE user_id = ?", (user["id"],)
            ).fetchone()
            current_revision = row["revision"] if row else 0
            if revision != current_revision:
                connection.rollback()
                self.json_response(
                    HTTPStatus.CONFLICT,
                    {
                        "error": "Данные изменились на другом устройстве",
                        "revision": current_revision,
                        "payload": json.loads(row["payload"]) if row else {},
                        "updatedAt": row["updated_at"] if row else 0,
                    },
                )
                return
            new_revision = current_revision + 1
            connection.execute(
                """
                INSERT INTO sync_documents(user_id, revision, payload, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    revision = excluded.revision,
                    payload = excluded.payload,
                    updated_at = excluded.updated_at
                """,
                (user["id"], new_revision, encoded, now),
            )
            connection.commit()
        self.json_response(HTTPStatus.OK, {"revision": new_revision, "updatedAt": now})

    def handle_auth(self, path: str) -> None:
        if not self.auth_rate_allowed():
            self.json_response(HTTPStatus.TOO_MANY_REQUESTS, {"error": "Слишком много попыток. Подождите минуту."})
            return
        value = self.read_json()
        if value is None:
            return
        username = str(value.get("username", "")).strip()
        password = str(value.get("password", ""))
        if not USERNAME_RE.fullmatch(username):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Логин: 3–32 латинских символа, цифры, точка, дефис или _"})
            return
        if len(password) < 8 or len(password) > 200:
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Пароль должен содержать не менее 8 символов"})
            return
        now = int(time.time())
        if path == "/api/register":
            if not ALLOW_REGISTRATION:
                self.json_response(HTTPStatus.FORBIDDEN, {"error": "Регистрация отключена"})
                return
            try:
                with db() as connection:
                    cursor = connection.execute(
                        "INSERT INTO users(username, password_hash, created_at) VALUES (?, ?, ?)",
                        (username, hash_password(password), now),
                    )
                    user_id = cursor.lastrowid
            except sqlite3.IntegrityError:
                self.json_response(HTTPStatus.CONFLICT, {"error": "Такой логин уже существует"})
                return
        else:
            with db() as connection:
                user = connection.execute(
                    "SELECT id, username, password_hash FROM users WHERE username = ? COLLATE NOCASE", (username,)
                ).fetchone()
            if not user or not verify_password(password, user["password_hash"]):
                self.json_response(HTTPStatus.UNAUTHORIZED, {"error": "Неверный логин или пароль"})
                return
            user_id = user["id"]
            username = user["username"]
        token = self.create_session(user_id)
        self.json_response(
            HTTPStatus.OK,
            {"authenticated": True, "username": username},
            {"Set-Cookie": self.session_cookie(token)},
        )

    def serve_static(self, path: str) -> None:
        name = "index.html" if path in {"", "/"} else path.lstrip("/")
        if name not in STATIC_FILES:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        file_path = ROOT / name
        try:
            body = file_path.read_bytes()
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        if file_path.suffix in {".js", ".css", ".json", ".webmanifest", ".html", ".md"}:
            content_type += "; charset=utf-8"
        self.send_response(HTTPStatus.OK)
        self.common_headers()
        self.send_header("Content-Type", content_type)
        revalidate = file_path.suffix in {".html", ".js", ".css", ".webmanifest"}
        self.send_header("Cache-Control", "no-cache" if revalidate else "public, max-age=3600")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    initialize_database()
    print(f"Trainer: http://{HOST}:{PORT}")
    print(f"Database: {DATABASE}")
    ThreadingHTTPServer((HOST, PORT), TrainerHandler).serve_forever()
