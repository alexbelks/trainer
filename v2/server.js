import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATABASE = path.resolve(process.env.TRAINER_V2_DATABASE || path.join(ROOT, "data", "trainer-v2.db"));
const BLOB_ROOT = path.resolve(process.env.TRAINER_V2_BLOB_ROOT || path.join(ROOT, "data", "blobs"));
const CLIENT_ROOT = path.join(ROOT, "client");
const HOST = process.env.TRAINER_V2_HOST || "127.0.0.1";
const PORT = Number(process.env.TRAINER_V2_PORT || 8082);
const MAX_BLOB_SIZE = 256 * 1024 * 1024;

fs.mkdirSync(path.dirname(DATABASE), { recursive: true });
fs.mkdirSync(BLOB_ROOT, { recursive: true });

const database = new Database(DATABASE);
database.pragma("journal_mode = WAL");
database.pragma("foreign_keys = ON");
database.exec(`
  CREATE TABLE IF NOT EXISTS blobs (
    hash TEXT PRIMARY KEY,
    size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
    media_type TEXT,
    created_at INTEGER NOT NULL,
    verified_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS blobs_created_idx ON blobs(created_at);

  CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY,
    blob_hash TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (blob_hash) REFERENCES blobs(hash)
  );
  CREATE INDEX IF NOT EXISTS files_blob_hash_idx ON files(blob_hash);

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    root_hash TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_name_unique_idx
    ON subscriptions(name);

  CREATE TABLE IF NOT EXISTS subscription_patterns (
    subscription_id TEXT NOT NULL,
    pattern TEXT NOT NULL,
    PRIMARY KEY (subscription_id, pattern),
    FOREIGN KEY (subscription_id)
      REFERENCES subscriptions(id)
      ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS subscription_patterns_subscription_idx
    ON subscription_patterns(subscription_id);

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subscription_id TEXT NOT NULL,
    type TEXT NOT NULL,
    path TEXT,
    from_path TEXT,
    to_path TEXT,
    old_hash TEXT,
    new_hash TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (subscription_id)
      REFERENCES subscriptions(id)
      ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS events_subscription_idx
    ON events(subscription_id, id);
`);

function now() {
  return Date.now();
}

function blobPath(hash) {
  return path.join(BLOB_ROOT, hash.slice(0, 2), hash.slice(2, 4), hash);
}

function normalizeLogicalPath(value) {
  if (!value || !value.startsWith("/") || value.includes("\0")) {
    const error = new Error("A non-empty absolute file path is required");
    error.statusCode = 400;
    throw error;
  }
  const normalized = path.posix.normalize(value);
  if (normalized !== value || normalized === "/" || normalized.startsWith("/../")) {
    const error = new Error("Invalid file path");
    error.statusCode = 400;
    throw error;
  }
  return normalized;
}

function logicalPath(url) {
  return normalizeLogicalPath(url.searchParams.get("path"));
}

function readJsonBody(request) {
  return readBody(request).then((body) => {
    try {
      return JSON.parse(body.toString("utf8"));
    } catch {
      const error = new Error("Invalid JSON");
      error.statusCode = 400;
      throw error;
    }
  });
}

function globToRegExp(pattern) {
  let source = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "*" && pattern[index + 1] === "*") {
      index += 1;
      if (pattern[index + 1] === "/") {
        index += 1;
        source += "(?:.*/)?";
      } else {
        source += ".*";
      }
    } else if (character === "*") {
      source += "[^/]*";
    } else if (character === "?") {
      source += "[^/]";
    } else {
      source += character.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  return new RegExp(`${source}$`);
}

function matchesPattern(filePath, pattern) {
  return globToRegExp(pattern).test(filePath);
}

function entryDigest(filePath, blobHash) {
  return crypto.createHash("sha256").update(`${filePath}\0${blobHash}`).digest();
}

function xorBuffers(left, right) {
  const result = Buffer.from(left);
  for (let index = 0; index < result.length; index += 1) {
    result[index] ^= right[index];
  }
  return result;
}

function hashHexToBuffer(hash) {
  return hash ? Buffer.from(hash, "hex") : Buffer.alloc(32);
}

function recalculateSubscription(subscriptionId) {
  const patterns = database
    .prepare("SELECT pattern FROM subscription_patterns WHERE subscription_id = ?")
    .all(subscriptionId)
    .map((row) => row.pattern);
  const files = database.prepare("SELECT path, blob_hash FROM files ORDER BY path").all();
  const selected = files.filter((file) => patterns.some((pattern) => matchesPattern(file.path, pattern)));
  let aggregate = Buffer.alloc(32);
  for (const file of selected) {
    aggregate = xorBuffers(aggregate, entryDigest(file.path, file.blob_hash));
  }
  const rootHash = aggregate.toString("hex");
  database
    .prepare("UPDATE subscriptions SET root_hash = ?, updated_at = ? WHERE id = ?")
    .run(rootHash, now(), subscriptionId);
  return { rootHash, filesCount: selected.length };
}

function updateSubscriptionsForFile(filePath, oldBlobHash, newBlobHash) {
  const rows = database.prepare(`
    SELECT DISTINCT s.id
    FROM subscriptions s
    JOIN subscription_patterns p ON p.subscription_id = s.id
  `).all();
  for (const row of rows) {
    const patterns = database
      .prepare("SELECT pattern FROM subscription_patterns WHERE subscription_id = ?")
      .all(row.id);
    if (patterns.some((pattern) => matchesPattern(filePath, pattern.pattern))) {
      const subscription = database
        .prepare("SELECT root_hash FROM subscriptions WHERE id = ?")
        .get(row.id);
      if (!subscription?.root_hash) {
        recalculateSubscription(row.id);
        continue;
      }
      let aggregate = hashHexToBuffer(subscription.root_hash);
      if (oldBlobHash && oldBlobHash !== newBlobHash) {
        aggregate = xorBuffers(aggregate, entryDigest(filePath, oldBlobHash));
      }
      if (newBlobHash && oldBlobHash !== newBlobHash) {
        aggregate = xorBuffers(aggregate, entryDigest(filePath, newBlobHash));
      }
      database
        .prepare("UPDATE subscriptions SET root_hash = ?, updated_at = ? WHERE id = ?")
        .run(aggregate.toString("hex"), now(), row.id);
    }
  }
}

function matchingSubscriptionIds(filePaths) {
  const rows = database.prepare(`
    SELECT DISTINCT s.id, p.pattern
    FROM subscriptions s
    JOIN subscription_patterns p ON p.subscription_id = s.id
  `).all();
  const ids = new Set();
  for (const row of rows) {
    if (filePaths.some((filePath) => matchesPattern(filePath, row.pattern))) {
      ids.add(row.id);
    }
  }
  return [...ids];
}

function addFileEvent({ type, path: filePath = null, fromPath = null, toPath = null, oldHash = null, newHash = null }, filePaths) {
  const insert = database.prepare(`
    INSERT INTO events(
      subscription_id, type, path, from_path, to_path, old_hash, new_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const timestamp = now();
  for (const subscriptionId of matchingSubscriptionIds(filePaths)) {
    insert.run(subscriptionId, type, filePath, fromPath, toPath, oldHash, newHash, timestamp);
  }
}

function sendJson(response, statusCode, value) {
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
  });
  response.end(body);
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

async function serveClient(url, response, headOnly = false) {
  const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filename = path.resolve(CLIENT_ROOT, `.${requested}`);
  if (filename !== CLIENT_ROOT && !filename.startsWith(`${CLIENT_ROOT}${path.sep}`)) {
    sendJson(response, 403, { error: "Forbidden" });
    return;
  }
  try {
    const stat = await fsp.stat(filename);
    if (!stat.isFile()) throw new Error("Not a file");
    response.writeHead(200, {
      "Content-Type": CONTENT_TYPES[path.extname(filename)] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
    });
    if (headOnly) response.end();
    else fs.createReadStream(filename).pipe(response);
  } catch {
    sendJson(response, 404, { error: "Not found" });
  }
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BLOB_SIZE) {
      const error = new Error("Blob is too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function putFile(filePath, request, response) {
  const data = await readBody(request);
  const hash = crypto.createHash("sha256").update(data).digest("hex");
  const previousFile = database
    .prepare("SELECT blob_hash FROM files WHERE path = ?")
    .get(filePath);
  const destination = blobPath(hash);
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  const existed = fs.existsSync(destination);

  if (!existed) {
    const temporary = `${destination}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fsp.writeFile(temporary, data, { mode: 0o640 });
    await fsp.rename(temporary, destination);
  }

  const timestamp = now();
  database.prepare(`
    INSERT INTO blobs(hash, size_bytes, media_type, created_at, verified_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(hash) DO UPDATE SET
      size_bytes = excluded.size_bytes,
      media_type = COALESCE(excluded.media_type, blobs.media_type),
      verified_at = excluded.verified_at
  `).run(hash, data.length, request.headers["content-type"] || null, timestamp, timestamp);

  database.prepare(`
    INSERT INTO files(path, blob_hash, size_bytes, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(path) DO UPDATE SET
      blob_hash = excluded.blob_hash,
      size_bytes = excluded.size_bytes,
      updated_at = excluded.updated_at
  `).run(filePath, hash, data.length, timestamp);
  updateSubscriptionsForFile(filePath, previousFile?.blob_hash || null, hash);
  if (!previousFile || previousFile.blob_hash !== hash) {
    addFileEvent({
      type: previousFile ? "file_updated" : "file_added",
      path: filePath,
      oldHash: previousFile?.blob_hash || null,
      newHash: hash,
    }, [filePath]);
  }

  sendJson(response, 201, {
    ok: true,
    path: filePath,
    hash,
    sizeBytes: data.length,
    existed,
  });
}

function getFile(filePath, response, headOnly = false) {
  const file = database.prepare("SELECT * FROM files WHERE path = ?").get(filePath);
  const hash = file?.blob_hash;
  const record = hash ? database.prepare("SELECT * FROM blobs WHERE hash = ?").get(hash) : null;
  const filename = record ? blobPath(hash) : null;
  if (!record || !filename || !fs.existsSync(filename)) {
    sendJson(response, 404, { error: "File not found" });
    return;
  }
  response.writeHead(200, {
    "Content-Type": record.media_type || "application/octet-stream",
    "Content-Length": record.size_bytes,
    "ETag": `\"${hash}\"`,
  });
  if (headOnly) response.end();
  else fs.createReadStream(filename).pipe(response);
}

function getFileHash(filePath, response) {
  const file = database
    .prepare("SELECT path, blob_hash, size_bytes, updated_at FROM files WHERE path = ?")
    .get(filePath);
  if (!file) {
    sendJson(response, 404, { error: "File not found" });
    return;
  }
  sendJson(response, 200, {
    path: file.path,
    hash: file.blob_hash,
    sizeBytes: file.size_bytes,
    updatedAt: file.updated_at,
  });
}

function deleteFile(filePath, response) {
  const file = database.prepare("SELECT blob_hash FROM files WHERE path = ?").get(filePath);
  if (!file) {
    sendJson(response, 404, { error: "File not found" });
    return;
  }
  database.prepare("DELETE FROM files WHERE path = ?").run(filePath);
  updateSubscriptionsForFile(filePath, file.blob_hash, null);
  addFileEvent({
    type: "file_deleted",
    path: filePath,
    oldHash: file.blob_hash,
  }, [filePath]);
  sendJson(response, 200, {
    ok: true,
    path: filePath,
    deleted: true,
    blobRetained: true,
  });
}

async function moveFile(request, response) {
  const payload = await readJsonBody(request);
  let from;
  let to;
  try {
    from = normalizeLogicalPath(payload?.from);
    to = normalizeLogicalPath(payload?.to);
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
    return;
  }
  if (from === to) {
    sendJson(response, 400, { error: "Source and destination paths must differ" });
    return;
  }
  const source = database.prepare("SELECT blob_hash, size_bytes FROM files WHERE path = ?").get(from);
  if (!source) {
    sendJson(response, 404, { error: "Source file not found" });
    return;
  }
  if (database.prepare("SELECT 1 FROM files WHERE path = ?").get(to)) {
    sendJson(response, 409, { error: "Destination file already exists" });
    return;
  }

  const timestamp = now();
  const move = database.transaction(() => {
    updateSubscriptionsForFile(from, source.blob_hash, null);
    database.prepare("DELETE FROM files WHERE path = ?").run(from);
    database.prepare(
      "INSERT INTO files(path, blob_hash, size_bytes, updated_at) VALUES (?, ?, ?, ?)"
    ).run(to, source.blob_hash, source.size_bytes, timestamp);
    updateSubscriptionsForFile(to, null, source.blob_hash);
    addFileEvent({
      type: "file_moved",
      fromPath: from,
      toPath: to,
      oldHash: source.blob_hash,
      newHash: source.blob_hash,
    }, [from, to]);
  });
  move();

  sendJson(response, 200, {
    ok: true,
    from,
    to,
    hash: source.blob_hash,
    sizeBytes: source.size_bytes,
  });
}

async function createSubscription(request, response) {
  const payload = await readJsonBody(request);
  if (!payload || typeof payload.name !== "string" || !payload.name.trim()) {
    sendJson(response, 400, { error: "name is required" });
    return;
  }
  const name = payload.name.trim();
  if (name.includes("/") || name.includes("\0")) {
    sendJson(response, 400, { error: "Subscription name cannot contain /" });
    return;
  }
  if (!Array.isArray(payload.patterns) || payload.patterns.length === 0) {
    sendJson(response, 400, { error: "patterns must be a non-empty array" });
    return;
  }
  const patterns = [...new Set(payload.patterns)].filter(
    (pattern) => typeof pattern === "string" && pattern.startsWith("/") && !pattern.includes("\0")
  );
  if (patterns.length !== payload.patterns.length) {
    sendJson(response, 400, { error: "Every pattern must be an absolute non-empty string" });
    return;
  }

  const id = `sub_${crypto.randomUUID()}`;
  const timestamp = now();
  if (database.prepare("SELECT 1 FROM subscriptions WHERE name = ?").get(name)) {
    sendJson(response, 409, { error: "Subscription name already exists" });
    return;
  }
  database.prepare(
    "INSERT INTO subscriptions(id, name, created_at, updated_at) VALUES (?, ?, ?, ?)"
  ).run(id, name, timestamp, timestamp);
  const insertPattern = database.prepare(
    "INSERT INTO subscription_patterns(subscription_id, pattern) VALUES (?, ?)"
  );
  const insertPatterns = database.transaction(() => {
    for (const pattern of patterns) insertPattern.run(id, pattern);
  });
  insertPatterns();

  const state = recalculateSubscription(id);
  sendJson(response, 201, {
    ok: true,
    name,
    patterns,
    ...state,
  });
}

function listSubscriptions(url, response) {
  const prefix = url.searchParams.get("prefix");
  const rows = prefix
    ? database.prepare(`
        SELECT name, root_hash, created_at, updated_at
        FROM subscriptions WHERE name LIKE ? ORDER BY name
      `).all(`${prefix}%`)
    : database.prepare(`
        SELECT name, root_hash, created_at, updated_at
        FROM subscriptions ORDER BY name
      `).all();
  sendJson(response, 200, {
    subscriptions: rows.map((row) => ({
      name: row.name,
      rootHash: row.root_hash,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  });
}

function getSubscription(subscriptionName, response) {
  const subscription = database
    .prepare("SELECT id, name, root_hash, created_at, updated_at FROM subscriptions WHERE name = ?")
    .get(subscriptionName);
  if (!subscription) {
    sendJson(response, 404, { error: "Subscription not found" });
    return;
  }
  const patterns = database
    .prepare("SELECT pattern FROM subscription_patterns WHERE subscription_id = ? ORDER BY pattern")
    .all(subscription.id)
    .map((row) => row.pattern);
  const files = database.prepare("SELECT path, blob_hash, size_bytes, updated_at FROM files ORDER BY path").all()
    .filter((file) => patterns.some((pattern) => matchesPattern(file.path, pattern)));
  sendJson(response, 200, {
    name: subscription.name,
    patterns,
    rootHash: subscription.root_hash,
    filesCount: files.length,
    files,
    createdAt: subscription.created_at,
    updatedAt: subscription.updated_at,
  });
}

function getSubscriptionHash(subscriptionName, response) {
  const subscription = database
    .prepare("SELECT name, root_hash, updated_at FROM subscriptions WHERE name = ?")
    .get(subscriptionName);
  if (!subscription) {
    sendJson(response, 404, { error: "Subscription not found" });
    return;
  }
  sendJson(response, 200, {
    name: subscription.name,
    rootHash: subscription.root_hash,
    updatedAt: subscription.updated_at,
  });
}

function getSubscriptionEvents(subscriptionName, url, response) {
  const subscription = database
    .prepare("SELECT id FROM subscriptions WHERE name = ?")
    .get(subscriptionName);
  if (!subscription) {
    sendJson(response, 404, { error: "Subscription not found" });
    return;
  }

  const parsedAfter = Number(url.searchParams.get("after") || 0);
  const parsedLimit = Number(url.searchParams.get("limit") || 100);
  if (!Number.isInteger(parsedAfter) || parsedAfter < 0 || !Number.isInteger(parsedLimit) || parsedLimit < 1) {
    sendJson(response, 400, { error: "after must be a non-negative integer and limit must be positive" });
    return;
  }
  const limit = Math.min(parsedLimit, 500);
  const rows = database.prepare(`
    SELECT id, type, path, from_path, to_path, old_hash, new_hash, created_at
    FROM events
    WHERE subscription_id = ? AND id > ?
    ORDER BY id
    LIMIT ?
  `).all(subscription.id, parsedAfter, limit + 1);
  const hasMore = rows.length > limit;
  const events = rows.slice(0, limit).map((event) => ({
    id: event.id,
    type: event.type,
    ...(event.path ? { path: event.path } : {}),
    ...(event.from_path ? { fromPath: event.from_path } : {}),
    ...(event.to_path ? { toPath: event.to_path } : {}),
    ...(event.old_hash ? { oldHash: event.old_hash } : {}),
    ...(event.new_hash ? { newHash: event.new_hash } : {}),
    createdAt: event.created_at,
  }));
  sendJson(response, 200, {
    events,
    nextCursor: events.length ? events[events.length - 1].id : parsedAfter,
    hasMore,
  });
}

function getSubscriptionManifest(subscriptionName, response) {
  const subscription = database
    .prepare("SELECT id, name, root_hash, updated_at FROM subscriptions WHERE name = ?")
    .get(subscriptionName);
  if (!subscription) {
    sendJson(response, 404, { error: "Subscription not found" });
    return;
  }
  const patterns = database
    .prepare("SELECT pattern FROM subscription_patterns WHERE subscription_id = ?")
    .all(subscription.id)
    .map((row) => row.pattern);
  const files = database
    .prepare("SELECT path, blob_hash, size_bytes, updated_at FROM files ORDER BY path")
    .all()
    .filter((file) => patterns.some((pattern) => matchesPattern(file.path, pattern)))
    .map((file) => ({
      path: file.path,
      hash: file.blob_hash,
      sizeBytes: file.size_bytes,
      updatedAt: file.updated_at,
    }));
  const eventCursor = database
    .prepare("SELECT COALESCE(MAX(id), 0) AS cursor FROM events WHERE subscription_id = ?")
    .get(subscription.id).cursor;
  sendJson(response, 200, {
    name: subscription.name,
    rootHash: subscription.root_hash,
    eventCursor,
    filesCount: files.length,
    files,
    updatedAt: subscription.updated_at,
  });
}

function deleteSubscription(subscriptionName, response) {
  const subscription = database
    .prepare("SELECT id FROM subscriptions WHERE name = ?")
    .get(subscriptionName);
  if (!subscription) {
    sendJson(response, 404, { error: "Subscription not found" });
    return;
  }
  database.prepare("DELETE FROM subscriptions WHERE id = ?").run(subscription.id);
  sendJson(response, 200, {
    ok: true,
    name: subscriptionName,
    deleted: true,
  });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (request.method === "GET" && url.pathname === "/api/v2/health") {
      sendJson(response, 200, { ok: true, service: "trainer-v2" });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v2/files/hash") {
      getFileHash(logicalPath(url), response);
      return;
    }
    if (url.pathname === "/api/v2/files" && request.method === "PUT") {
      await putFile(logicalPath(url), request, response);
      return;
    }
    if (url.pathname === "/api/v2/files" && request.method === "GET") {
      getFile(logicalPath(url), response);
      return;
    }
    if (url.pathname === "/api/v2/files" && request.method === "HEAD") {
      getFile(logicalPath(url), response, true);
      return;
    }
    if (url.pathname === "/api/v2/files" && request.method === "DELETE") {
      deleteFile(logicalPath(url), response);
      return;
    }
    if (url.pathname === "/api/v2/files/move" && request.method === "POST") {
      await moveFile(request, response);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v2/subscriptions") {
      listSubscriptions(url, response);
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/v2/subscriptions") {
      await createSubscription(request, response);
      return;
    }
    const subscriptionEventsMatch = url.pathname.match(/^\/api\/v2\/subscriptions\/([^/]+)\/events$/);
    if (subscriptionEventsMatch && request.method === "GET") {
      getSubscriptionEvents(decodeURIComponent(subscriptionEventsMatch[1]), url, response);
      return;
    }
    const subscriptionManifestMatch = url.pathname.match(/^\/api\/v2\/subscriptions\/([^/]+)\/manifest$/);
    if (subscriptionManifestMatch && request.method === "GET") {
      getSubscriptionManifest(decodeURIComponent(subscriptionManifestMatch[1]), response);
      return;
    }
    const subscriptionHashMatch = url.pathname.match(/^\/api\/v2\/subscriptions\/([^/]+)\/hash$/);
    if (subscriptionHashMatch && request.method === "GET") {
      getSubscriptionHash(decodeURIComponent(subscriptionHashMatch[1]), response);
      return;
    }
    const subscriptionMatch = url.pathname.match(/^\/api\/v2\/subscriptions\/([^/]+)$/);
    if (subscriptionMatch && request.method === "GET") {
      getSubscription(decodeURIComponent(subscriptionMatch[1]), response);
      return;
    }
    if (subscriptionMatch && request.method === "DELETE") {
      deleteSubscription(decodeURIComponent(subscriptionMatch[1]), response);
      return;
    }
    if ((request.method === "GET" || request.method === "HEAD") && !url.pathname.startsWith("/api/")) {
      await serveClient(url, response, request.method === "HEAD");
      return;
    }
    sendJson(response, 404, { error: "Not found" });
  } catch (error) {
    console.error(error);
    sendJson(response, error.statusCode || 500, { error: error.message || "Internal server error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Trainer v2 listening on http://${HOST}:${PORT}`);
  console.log(`Database: ${DATABASE}`);
  console.log(`Blobs: ${BLOB_ROOT}`);
});
