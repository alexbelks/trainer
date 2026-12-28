#!/usr/bin/env python3
"""Small self-hosted server for the trainer: static files, accounts and sync."""

from __future__ import annotations

import hashlib
import hmac
import html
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
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
DATABASE = Path(os.environ.get("TRAINER_DATABASE", ROOT / "data" / "trainer.db")).resolve()
HOST = os.environ.get("TRAINER_HOST", "127.0.0.1")
PORT = int(os.environ.get("TRAINER_PORT", "8080"))
COOKIE_SECURE = os.environ.get("TRAINER_COOKIE_SECURE", "0") == "1"
ALLOW_REGISTRATION = os.environ.get("TRAINER_ALLOW_REGISTRATION", "1") == "1"
DECK_ADMIN = os.environ.get("TRAINER_DECK_ADMIN", "alexbelks").strip().casefold()
PET_API_KEY = os.environ.get("TRAINER_PET_API_KEY", "").strip()
SESSION_SECONDS = 30 * 24 * 60 * 60
MAX_BODY = 5 * 1024 * 1024
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
STATIC_FILES = {
    "index.html", "styles.css", "srs.js", "app.js", "sync.js", "words.json", "word-frequency-index.json", "irregular-verbs.json",
    "manifest.webmanifest", "icon.svg", "DATA_SOURCES.md",
}
AUTH_ATTEMPTS: dict[str, deque[float]] = defaultdict(deque)
SHARED_DECK_KEYS = ("wordOverrides", "customWords", "wordLinks")
CARD_PATCH_FIELDS = {
    "word", "translations", "d", "frequencyRank", "lemmaConfirmed",
    "followWithDependencies", "waitForDependencies", "directionOverride",
    "answerModeOverride", "coursePosition", "markdown", "unresolvedDependencies",
    "deleted", "custom",
}
TRANSLATION_URL = os.environ.get(
    "TRAINER_TRANSLATION_URL",
    "https://api.mymemory.translated.net/get",
).strip()
TRANSLATION_CACHE: dict[str, list[str]] = {}
TRANSLATION_WORD_RE = re.compile(r"^[a-z]+(?:'[a-z]+)?$")
BUILTIN_WORDS: list[dict] | None = None


def can_edit_deck(user: sqlite3.Row) -> bool:
    return str(user["username"]).casefold() == DECK_ADMIN


def split_sync_payload(payload: dict) -> tuple[dict, dict]:
    personal = {key: value for key, value in payload.items() if key not in SHARED_DECK_KEYS}
    shared = {key: payload.get(key, {}) for key in SHARED_DECK_KEYS}
    return personal, shared


def builtin_word_cards() -> list[dict]:
    global BUILTIN_WORDS
    if BUILTIN_WORDS is None:
        try:
            value = json.loads((ROOT / "words.json").read_text(encoding="utf-8"))
            words = value.get("words", []) if isinstance(value, dict) else []
            BUILTIN_WORDS = [word for word in words if isinstance(word, dict)]
        except (OSError, ValueError):
            BUILTIN_WORDS = []
    return BUILTIN_WORDS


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
            CREATE TABLE IF NOT EXISTS shared_documents (
                name TEXT PRIMARY KEY,
                revision INTEGER NOT NULL DEFAULT 0,
                payload TEXT NOT NULL DEFAULT '{}',
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS pet_suggestions (
                id TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at INTEGER NOT NULL,
                reviewed_at INTEGER,
                review_note TEXT
            );
            CREATE INDEX IF NOT EXISTS pet_suggestions_status_idx ON pet_suggestions(status, created_at);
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

    def require_pet_api(self) -> bool:
        authorization = self.headers.get("Authorization", "")
        scheme, _, supplied = authorization.partition(" ")
        if PET_API_KEY and scheme.casefold() == "bearer" and hmac.compare_digest(supplied.strip(), PET_API_KEY):
            return True
        self.json_response(
            HTTPStatus.UNAUTHORIZED,
            {"error": "Требуется API-токен питомца"},
            {"WWW-Authenticate": "Bearer"},
        )
        return False

    def require_deck_admin(self) -> sqlite3.Row | None:
        user = self.require_user()
        if not user:
            return None
        if not can_edit_deck(user):
            self.json_response(HTTPStatus.FORBIDDEN, {"error": "Только администратор может просматривать предложения"})
            return None
        return user

    @staticmethod
    def suggestion_value(value: object) -> dict | None:
        if not isinstance(value, dict):
            return None
        raw_card = value.get("card")
        if not isinstance(raw_card, dict):
            return None
        card = dict(raw_card or {})
        word = str(card.get("word", "")).strip()
        translations = card.get("translations", [])
        if isinstance(translations, str):
            translations = [translations]
        if not word or not isinstance(translations, list):
            return None
        clean_translations = list(dict.fromkeys(
            str(item).strip() for item in translations if str(item).strip()
        ))[:10]
        if not clean_translations or len(word) > 500:
            return None
        clean_card = {
            key: card[key] for key in CARD_PATCH_FIELDS
            if key in card
        }
        clean_card["word"] = word
        clean_card["translations"] = clean_translations
        card_id = str(card.get("id", value.get("cardId", ""))).strip() or None
        if card_id:
            clean_card["id"] = card_id
        raw_related = value.get("relatedCards", [])
        if not isinstance(raw_related, list) or len(raw_related) > 100:
            return None
        related = []
        for related_item in raw_related:
            if not isinstance(related_item, dict):
                return None
            related_id = str(related_item.get("id", "")).strip()
            related_changes = related_item.get("changes", related_item.get("card", {}))
            if not related_id or not isinstance(related_changes, dict):
                return None
            clean_changes = {
                key: related_changes[key] for key in CARD_PATCH_FIELDS
                if key in related_changes
            }
            if not clean_changes:
                return None
            related.append({
                "id": related_id,
                "changes": clean_changes,
                "links": related_item.get("links") if isinstance(related_item.get("links"), dict) else None,
            })
        links = value.get("links") if isinstance(value.get("links"), dict) else None
        return {
            "word": word,
            "translations": clean_translations,
            "cardId": card_id,
            "card": clean_card,
            "relatedCards": related,
            "links": links,
            "reason": str(value.get("reason", "")).strip()[:2000],
            "source": str(value.get("source", "pet")).strip()[:100],
        }

    @staticmethod
    def apply_pet_suggestion(connection: sqlite3.Connection, suggestion: dict) -> str:
        row = connection.execute(
            "SELECT revision, payload FROM shared_documents WHERE name = 'word-deck'"
        ).fetchone()
        payload = json.loads(row["payload"]) if row else {}
        for key in SHARED_DECK_KEYS:
            if not isinstance(payload.get(key), dict):
                payload[key] = {}

        def apply_card(card_id: str | None, changes: dict, links: dict | None = None) -> str:
            target_id = card_id or f"custom-{secrets.token_urlsafe(12)}"
            cleaned = {key: changes[key] for key in CARD_PATCH_FIELDS if key in changes}
            cleaned["id"] = target_id
            cleaned["updatedAt"] = int(time.time() * 1000)
            builtin_ids = {str(card.get("id", "")) for card in builtin_word_cards()}
            is_builtin = target_id in builtin_ids
            if cleaned.get("custom") is True or target_id in payload["customWords"] or (target_id not in payload["wordOverrides"] and not is_builtin):
                payload["customWords"][target_id] = {
                    **payload["customWords"].get(target_id, {}), **cleaned, "custom": True,
                }
            else:
                payload["wordOverrides"][target_id] = {
                    **payload["wordOverrides"].get(target_id, {}), **cleaned,
                }
            if isinstance(links, dict):
                payload["wordLinks"][target_id] = {
                    **payload["wordLinks"].get(target_id, {}),
                    **{key: links[key] for key in ("childIds", "automaticChildIds", "deleted") if key in links},
                    "updatedAt": cleaned["updatedAt"],
                }
            return target_id

        main_card = suggestion.get("card") or {
            "word": suggestion["word"], "translations": suggestion["translations"]
        }
        apply_card(suggestion.get("cardId"), main_card, suggestion.get("links"))
        for related in suggestion.get("relatedCards", []):
            apply_card(related["id"], related["changes"], related.get("links"))
        encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        now = int(time.time() * 1000)
        revision = (row["revision"] if row else 0) + 1
        connection.execute(
            """
            INSERT INTO shared_documents(name, revision, payload, updated_at)
            VALUES ('word-deck', ?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET revision = excluded.revision,
              payload = excluded.payload, updated_at = excluded.updated_at
            """, (revision, encoded, now),
        )
        return encoded

    def do_GET(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = parsed_path.path
        if path == "/api/pet/openapi.json":
            forwarded_proto = self.headers.get("X-Forwarded-Proto", "https").split(",", 1)[0].strip()
            public_host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host", "localhost")
            self.json_response(HTTPStatus.OK, {
                "openapi": "3.1.0",
                "info": {"title": "Trainer Pet API", "version": "1.0"},
                "servers": [{"url": f"{forwarded_proto}://{public_host}"}],
                "components": {"securitySchemes": {
                    "petBearer": {"type": "http", "scheme": "bearer"},
                }},
                "security": [{"petBearer": []}],
                "paths": {
                    "/api/pet/test": {
                        "get": {
                            "operationId": "petTestGet",
                            "summary": "Check Trainer Pet API access",
                            "responses": {"200": {"description": "API is available"}},
                        },
                        "post": {
                            "operationId": "petTestPost",
                            "summary": "Send a test suggestion payload",
                            "requestBody": {"required": True, "content": {
                                "application/json": {"schema": {"type": "object"}},
                            }},
                            "responses": {"200": {"description": "Payload received"}},
                        },
                    },
                    "/api/pet/cards": {
                        "get": {
                            "operationId": "findPetCards",
                            "summary": "Find existing cards by id or English word",
                            "parameters": [
                                {"name": "id", "in": "query", "schema": {"type": "string"}},
                                {"name": "word", "in": "query", "schema": {"type": "string"}},
                            ],
                            "responses": {"200": {"description": "Matching cards with effective settings and links"}},
                        },
                    },
                    "/api/pet/suggestions": {
                        "post": {
                            "operationId": "createPetSuggestion",
                            "summary": "Create a dictionary change suggestion for review",
                            "requestBody": {"required": True, "content": {
                                "application/json": {"schema": {
                                    "type": "object",
                                    "required": ["card"],
                                    "properties": {
                                        "card": {"type": "object", "required": ["word", "translations"], "properties": {
                                            "id": {"type": "string"}, "word": {"type": "string"},
                                            "translations": {"type": "array", "items": {"type": "string"}},
                                            "d": {"type": "number"}, "frequencyRank": {"type": ["number", "null"]},
                                            "lemmaConfirmed": {"type": "boolean"}, "followWithDependencies": {"type": "boolean"},
                                            "waitForDependencies": {"type": "boolean"}, "directionOverride": {"type": ["string", "null"]},
                                            "answerModeOverride": {"type": ["string", "null"]}, "coursePosition": {"type": ["integer", "null"]},
                                            "markdown": {"type": "boolean"}, "unresolvedDependencies": {"type": "array", "items": {"type": "string"}},
                                            "deleted": {"type": "boolean"}, "custom": {"type": "boolean"}
                                        }},
                                        "relatedCards": {"type": "array", "items": {"type": "object", "required": ["id", "changes"], "properties": {
                                            "id": {"type": "string"}, "changes": {"type": "object"},
                                            "links": {"type": "object", "properties": {"childIds": {"type": "array", "items": {"type": "string"}}, "automaticChildIds": {"type": "array", "items": {"type": "string"}}}}
                                        }}},
                                        "links": {"type": "object", "properties": {"childIds": {"type": "array", "items": {"type": "string"}}, "automaticChildIds": {"type": "array", "items": {"type": "string"}}}},
                                        "reason": {"type": "string"},
                                    },
                                }},
                            }},
                            "responses": {"201": {"description": "Suggestion queued for review"}},
                        },
                    },
                },
            })
            return
        if path == "/api/pet/test":
            if not self.require_pet_api():
                return
            self.json_response(HTTPStatus.OK, {
                "ok": True,
                "service": "trainer-pet-api",
                "message": "GET выполнен успешно",
                "writeTestAvailable": True,
            })
            return
        if path == "/api/health":
            self.json_response(HTTPStatus.OK, {"ok": True})
            return
        if path == "/api/account":
            user = self.current_user()
            if not user:
                self.json_response(HTTPStatus.UNAUTHORIZED, {"authenticated": False})
            else:
                self.json_response(
                    HTTPStatus.OK,
                    {"authenticated": True, "username": user["username"], "canEditDeck": can_edit_deck(user)},
                )
            return
        if path == "/api/translate":
            user = self.require_user()
            if not user:
                return
            if not can_edit_deck(user):
                self.json_response(HTTPStatus.FORBIDDEN, {"error": "Изменять общую колоду может только администратор"})
                return
            word = (parse_qs(parsed_path.query).get("word") or [""])[0].strip().casefold()
            if not TRANSLATION_WORD_RE.fullmatch(word) or len(word) > 60:
                self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Укажите одно английское слово"})
                return
            try:
                translations = self.translate_word(word)
            except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as error:
                print(f"Translation failed for {word!r}: {error}")
                self.json_response(HTTPStatus.BAD_GATEWAY, {"error": "Сервис перевода временно недоступен"})
                return
            if not translations:
                self.json_response(HTTPStatus.NOT_FOUND, {"error": "Перевод для этого слова не найден"})
                return
            self.json_response(HTTPStatus.OK, {"word": word, "translations": translations})
            return
        if path == "/api/pet/cards":
            if not self.require_pet_api():
                return
            query = parse_qs(parsed_path.query)
            requested_id = (query.get("id") or [""])[0].strip()
            requested_word = (query.get("word") or [""])[0].strip().casefold()
            if not requested_id and not requested_word:
                self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Укажите id или word"})
                return
            with db() as connection:
                shared_row = connection.execute(
                    "SELECT payload FROM shared_documents WHERE name = 'word-deck'"
                ).fetchone()
            shared = json.loads(shared_row["payload"]) if shared_row else {}
            overrides = shared.get("wordOverrides", {}) if isinstance(shared.get("wordOverrides"), dict) else {}
            custom = shared.get("customWords", {}) if isinstance(shared.get("customWords"), dict) else {}
            links = shared.get("wordLinks", {}) if isinstance(shared.get("wordLinks"), dict) else {}
            cards = []
            for base in builtin_word_cards():
                card_id = str(base.get("id", ""))
                effective = {**base, **(overrides.get(card_id) or {})}
                if requested_id and card_id != requested_id:
                    continue
                if requested_word and str(effective.get("word", "")).casefold() != requested_word:
                    continue
                effective["links"] = links.get(card_id, {})
                effective["source"] = "builtin"
                cards.append(effective)
            for card_id, base in custom.items():
                if not isinstance(base, dict):
                    continue
                effective = {**base, "id": card_id, "links": links.get(card_id, {}), "source": "custom"}
                if requested_id and card_id != requested_id:
                    continue
                if requested_word and str(effective.get("word", "")).casefold() != requested_word:
                    continue
                cards.append(effective)
            self.json_response(HTTPStatus.OK, {"cards": cards[:20]})
            return
        if path == "/api/pet/suggestions":
            user = self.require_deck_admin()
            if not user:
                return
            requested_status = (parse_qs(parsed_path.query).get("status") or ["pending"])[0]
            allowed_statuses = {"pending", "approved", "rejected", "all"}
            if requested_status not in allowed_statuses:
                self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Недопустимый статус предложения"})
                return
            with db() as connection:
                if requested_status == "all":
                    rows = connection.execute(
                        "SELECT id, payload, status, created_at, reviewed_at, review_note FROM pet_suggestions ORDER BY created_at DESC LIMIT 100"
                    ).fetchall()
                else:
                    rows = connection.execute(
                        "SELECT id, payload, status, created_at, reviewed_at, review_note FROM pet_suggestions WHERE status = ? ORDER BY created_at DESC LIMIT 100",
                        (requested_status,),
                    ).fetchall()
            suggestions = []
            for row in rows:
                item = json.loads(row["payload"])
                item.update({
                    "id": row["id"],
                    "status": row["status"],
                    "createdAt": row["created_at"],
                    "reviewedAt": row["reviewed_at"],
                    "reviewNote": row["review_note"] or "",
                })
                suggestions.append(item)
            self.json_response(HTTPStatus.OK, {"suggestions": suggestions})
            return
        if path == "/api/sync":
            user = self.require_user()
            if not user:
                return
            with db() as connection:
                row = connection.execute(
                    "SELECT revision, payload, updated_at FROM sync_documents WHERE user_id = ?", (user["id"],)
                ).fetchone()
                shared_row = connection.execute(
                    "SELECT revision, payload, updated_at FROM shared_documents WHERE name = 'word-deck'"
                ).fetchone()
            personal_payload = json.loads(row["payload"]) if row else {}
            personal_payload, legacy_shared = split_sync_payload(personal_payload)
            shared_payload = json.loads(shared_row["payload"]) if shared_row else None
            # On the first deployment, the administrator's existing local/per-user deck
            # is allowed to become the initial shared deck on the next PUT.
            if shared_payload is None and can_edit_deck(user) and any(legacy_shared.values()):
                shared_payload = legacy_shared
            self.json_response(
                HTTPStatus.OK,
                {
                    "revision": row["revision"] if row else 0,
                    "payload": personal_payload,
                    "updatedAt": row["updated_at"] if row else 0,
                    "deckRevision": shared_row["revision"] if shared_row else 0,
                    "sharedDeck": shared_payload,
                    "canEditDeck": can_edit_deck(user),
                },
            )
            return
        self.serve_static(path)

    def translate_word(self, word: str) -> list[str]:
        cached = TRANSLATION_CACHE.get(word)
        if cached:
            return cached
        if not TRANSLATION_URL:
            raise ValueError("translation service is disabled")
        query = urlencode({"q": word, "langpair": "en|ru", "mt": "1"})
        separator = "&" if "?" in TRANSLATION_URL else "?"
        request = Request(
            f"{TRANSLATION_URL}{separator}{query}",
            headers={"Accept": "application/json", "User-Agent": "Trainer/1.0"},
        )
        with urlopen(request, timeout=8) as response:
            payload = json.loads(response.read(256 * 1024).decode("utf-8"))

        candidates: list[tuple[float, str]] = []
        primary = payload.get("responseData", {}).get("translatedText")
        if isinstance(primary, str):
            candidates.append((10_000.0, primary))
        for match in payload.get("matches", []):
            if not isinstance(match, dict) or not isinstance(match.get("translation"), str):
                continue
            segment = str(match.get("segment") or "").strip().casefold()
            if segment and segment != word:
                continue
            try:
                quality = float(match.get("quality") or match.get("match") or 0)
            except (TypeError, ValueError):
                quality = 0
            candidates.append((quality, match["translation"]))

        translations: list[str] = []
        seen: set[str] = set()
        for _, candidate in sorted(candidates, key=lambda item: item[0], reverse=True):
            cleaned = re.sub(r"\s+", " ", html.unescape(candidate)).strip(" .;,")
            key = cleaned.casefold()
            if not cleaned or key == word or key in seen:
                continue
            seen.add(key)
            translations.append(cleaned)
            if len(translations) == 3:
                break
        if translations:
            TRANSLATION_CACHE[word] = translations
        return translations

    def do_POST(self) -> None:  # noqa: N802
        if not self.mutation_origin_allowed():
            self.json_response(HTTPStatus.FORBIDDEN, {"error": "Недопустимый источник запроса"})
            return
        path = urlparse(self.path).path
        if path == "/api/pet/test":
            if not self.require_pet_api():
                return
            value = self.read_json()
            if value is None:
                return
            self.json_response(HTTPStatus.OK, {
                "ok": True,
                "service": "trainer-pet-api",
                "message": "POST выполнен успешно; данные пока только приняты для теста",
                "received": value,
                "mutated": False,
            })
            return
        if path == "/api/pet/suggestions":
            if not self.require_pet_api():
                return
            value = self.read_json()
            if value is None:
                return
            suggestion = self.suggestion_value(value)
            if suggestion is None:
                self.json_response(
                    HTTPStatus.BAD_REQUEST,
            {"error": "Ожидается полная карточка card с word и непустым массивом translations"},
                )
                return
            suggestion_id = f"suggestion-{secrets.token_urlsafe(16)}"
            now = int(time.time() * 1000)
            with db() as connection:
                connection.execute(
                    "INSERT INTO pet_suggestions(id, payload, status, created_at) VALUES (?, ?, 'pending', ?)",
                    (suggestion_id, json.dumps(suggestion, ensure_ascii=False, separators=(",", ":")), now),
                )
            self.json_response(HTTPStatus.CREATED, {
                "ok": True,
                "id": suggestion_id,
                "status": "pending",
                "message": "Предложение сохранено и ожидает проверки",
            })
            return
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

    def do_PATCH(self) -> None:  # noqa: N802
        if not self.mutation_origin_allowed():
            self.json_response(HTTPStatus.FORBIDDEN, {"error": "Недопустимый источник запроса"})
            return
        path = urlparse(self.path).path
        match = re.fullmatch(r"/api/pet/suggestions/([^/]+)/review", path)
        if not match:
            self.json_response(HTTPStatus.NOT_FOUND, {"error": "Не найдено"})
            return
        if not self.require_deck_admin():
            return
        value = self.read_json()
        if value is None:
            return
        decision = str(value.get("decision", "")).strip().casefold()
        if decision not in {"approve", "reject"}:
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "decision должен быть approve или reject"})
            return
        status = "approved" if decision == "approve" else "rejected"
        note = str(value.get("note", "")).strip()[:2000]
        now = int(time.time() * 1000)
        with db() as connection:
            suggestion_row = connection.execute(
                "SELECT payload FROM pet_suggestions WHERE id = ? AND status = 'pending'",
                (match.group(1),),
            ).fetchone()
            if not suggestion_row:
                self.json_response(HTTPStatus.NOT_FOUND, {"error": "Предложение не найдено или уже проверено"})
                return
            applied = False
            if decision == "approve":
                self.apply_pet_suggestion(connection, json.loads(suggestion_row["payload"]))
                applied = True
            cursor = connection.execute(
                "UPDATE pet_suggestions SET status = ?, reviewed_at = ?, review_note = ? WHERE id = ? AND status = 'pending'",
                (status, now, note, match.group(1)),
            )
            if cursor.rowcount == 0:
                self.json_response(HTTPStatus.NOT_FOUND, {"error": "Предложение не найдено или уже проверено"})
                return
        self.json_response(HTTPStatus.OK, {"ok": True, "id": match.group(1), "status": status, "applied": applied})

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
        deck_revision = value.get("deckRevision", 0)
        payload = value.get("payload")
        if (
            not isinstance(revision, int) or revision < 0
            or not isinstance(deck_revision, int) or deck_revision < 0
            or not isinstance(payload, dict)
        ):
            self.json_response(HTTPStatus.BAD_REQUEST, {"error": "Некорректные данные синхронизации"})
            return
        personal_payload, shared_payload = split_sync_payload(payload)
        encoded = json.dumps(personal_payload, ensure_ascii=False, separators=(",", ":"))
        shared_encoded = json.dumps(shared_payload, ensure_ascii=False, separators=(",", ":"))
        if len(encoded.encode()) + len(shared_encoded.encode()) > MAX_BODY:
            self.json_response(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Данные слишком велики"})
            return
        now = int(time.time() * 1000)
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT revision, payload, updated_at FROM sync_documents WHERE user_id = ?", (user["id"],)
            ).fetchone()
            shared_row = connection.execute(
                "SELECT revision, payload, updated_at FROM shared_documents WHERE name = 'word-deck'"
            ).fetchone()
            current_revision = row["revision"] if row else 0
            current_deck_revision = shared_row["revision"] if shared_row else 0
            deck_conflict = can_edit_deck(user) and deck_revision != current_deck_revision
            if revision != current_revision or deck_conflict:
                connection.rollback()
                self.json_response(
                    HTTPStatus.CONFLICT,
                    {
                        "error": "Данные изменились на другом устройстве",
                        "revision": current_revision,
                        "payload": split_sync_payload(json.loads(row["payload"]))[0] if row else {},
                        "updatedAt": row["updated_at"] if row else 0,
                        "deckRevision": current_deck_revision,
                        "sharedDeck": json.loads(shared_row["payload"]) if shared_row else None,
                        "canEditDeck": can_edit_deck(user),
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
            new_deck_revision = current_deck_revision
            existing_shared_encoded = shared_row["payload"] if shared_row else None
            if can_edit_deck(user) and shared_encoded != existing_shared_encoded:
                new_deck_revision += 1
                connection.execute(
                    """
                    INSERT INTO shared_documents(name, revision, payload, updated_at)
                    VALUES ('word-deck', ?, ?, ?)
                    ON CONFLICT(name) DO UPDATE SET
                        revision = excluded.revision,
                        payload = excluded.payload,
                        updated_at = excluded.updated_at
                    """,
                    (new_deck_revision, shared_encoded, now),
                )
            connection.commit()
        self.json_response(
            HTTPStatus.OK,
            {
                "revision": new_revision,
                "deckRevision": new_deck_revision,
                "updatedAt": now,
                "canEditDeck": can_edit_deck(user),
            },
        )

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
            {"authenticated": True, "username": username, "canEditDeck": username.casefold() == DECK_ADMIN},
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
