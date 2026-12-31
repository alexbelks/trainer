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

  CREATE TABLE IF NOT EXISTS pet_proposals (
    id TEXT PRIMARY KEY,
    operation_json TEXT NOT NULL,
    preview_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'failed')),
    created_at INTEGER NOT NULL,
    reviewed_at INTEGER,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS pet_proposals_status_idx
    ON pet_proposals(status, created_at);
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

async function storeBuffer(filePath, data, mediaType = null, precondition = null) {
  const hash = crypto.createHash("sha256").update(data).digest("hex");
  const destination = blobPath(hash);
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  const existed = fs.existsSync(destination);

  if (!existed) {
    const temporary = `${destination}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fsp.writeFile(temporary, data, { mode: 0o640 });
    await fsp.rename(temporary, destination);
  }

  // Check immediately before the synchronous database updates, after all awaits.
  const previousFile = database
    .prepare("SELECT blob_hash FROM files WHERE path = ?")
    .get(filePath);
  if (precondition && (
    (precondition.ifNoneMatch === "*" && previousFile)
    || (precondition.ifMatch && (!previousFile || precondition.ifMatch !== `"${previousFile.blob_hash}"`))
  )) {
    const error = new Error("File changed; reload before saving");
    error.statusCode = 412;
    throw error;
  }
  const timestamp = now();
  database.prepare(`
    INSERT INTO blobs(hash, size_bytes, media_type, created_at, verified_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(hash) DO UPDATE SET
      size_bytes = excluded.size_bytes,
      media_type = COALESCE(excluded.media_type, blobs.media_type),
      verified_at = excluded.verified_at
  `).run(hash, data.length, mediaType, timestamp, timestamp);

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

  return {
    ok: true,
    path: filePath,
    hash,
    sizeBytes: data.length,
    existed,
  };
}

async function putFile(filePath, request, response) {
  let data = await readBody(request);
  const obsoleteAudio = [];
  const cardMatch = filePath.match(/^\/trainer\/decks\/([A-Za-z0-9][A-Za-z0-9_-]{0,80})\/cards\/([^/]+)\.json$/);
  if (cardMatch && String(request.headers["content-type"] || "").includes("application/json")) {
    try {
      const previous = readJsonFile(filePath);
      const next = JSON.parse(data.toString("utf8"));
      if (previous && next && typeof next === "object") {
        for (const side of ["front", "back"]) {
          if (Object.prototype.hasOwnProperty.call(next, side) && String(next[side]) !== String(previous[side] || "")) {
            const audioField = `audio${side[0].toUpperCase()}${side.slice(1)}`;
            if (previous[audioField]) obsoleteAudio.push(previous[audioField]);
            delete next[audioField];
            delete next[`${audioField}SourceHash`];
          }
        }
        data = Buffer.from(JSON.stringify(next), "utf8");
      }
    } catch {
      // Keep the original payload; storeBuffer will preserve existing behavior for invalid JSON.
    }
  }
  const saved = await storeBuffer(filePath, data, request.headers["content-type"] || null, {
    ifMatch: request.headers["if-match"],
    ifNoneMatch: request.headers["if-none-match"],
  });
  for (const audioPath of obsoleteAudio) deleteStoredFile(audioPath);
  sendJson(response, 201, saved);
}

function getFile(filePath, response, headOnly = false) {
  response.setHeader("X-Trainer-Conditional-Write", "1");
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

function deleteStoredFile(filePath) {
  const file = database.prepare("SELECT blob_hash FROM files WHERE path = ?").get(filePath);
  if (!file) return false;
  database.prepare("DELETE FROM files WHERE path = ?").run(filePath);
  updateSubscriptionsForFile(filePath, file.blob_hash, null);
  addFileEvent({
    type: "file_deleted",
    path: filePath,
    oldHash: file.blob_hash,
  }, [filePath]);
  return true;
}

function deleteFile(filePath, response) {
  if (!deleteStoredFile(filePath)) {
    sendJson(response, 404, { error: "File not found" });
    return;
  }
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

// Pet API works with decks and cards, not with the underlying blob paths.
const PET_API_TOKEN = process.env.TRAINER_PET_API_TOKEN || process.env.PET_API_TOKEN || "";
const TRAINER_TTS_URL = process.env.TRAINER_TTS_URL || "http://piper:5000/synthesize";

function petSlug(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(value)) {
    const error = new Error("slug must contain only latin letters, numbers, _ or -");
    error.statusCode = 400;
    throw error;
  }
  return value;
}

function petCardId(value) {
  if (value !== undefined && (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,120}$/.test(value))) {
    const error = new Error("Invalid card id");
    error.statusCode = 400;
    throw error;
  }
  return value || crypto.randomUUID();
}

function petDeckPath(slug) {
  return `/trainer/decks/${slug}/deck.json`;
}

function petCardPath(slug, id) {
  return `/trainer/decks/${slug}/cards/${id}.json`;
}

function petCardAudioPath(slug, id, side) {
  return `/trainer/decks/${slug}/cards/${id}/audio-${side}.mp3`;
}

async function writePetCard(slug, id, next, previous = null) {
  const before = previous || readJsonFile(petCardPath(slug, id));
  const value = { ...next, id };
  for (const side of ["front", "back"]) {
    if (before && Object.prototype.hasOwnProperty.call(next, side) && String(next[side]) !== String(before[side] || "")) {
      const audioField = `audio${side[0].toUpperCase()}${side.slice(1)}`;
      if (before[audioField]) deleteStoredFile(before[audioField]);
      delete value[audioField];
      delete value[`${audioField}SourceHash`];
    }
  }
  await writeJsonFile(petCardPath(slug, id), value);
  return value;
}

function readJsonFile(filePath) {
  const file = database.prepare("SELECT blob_hash FROM files WHERE path = ?").get(filePath);
  if (!file) return null;
  const filename = blobPath(file.blob_hash);
  if (!fs.existsSync(filename)) return null;
  try {
    return JSON.parse(fs.readFileSync(filename, "utf8"));
  } catch {
    const error = new Error(`Stored file is not valid JSON: ${filePath}`);
    error.statusCode = 500;
    throw error;
  }
}

async function writeJsonFile(filePath, value) {
  return storeBuffer(filePath, Buffer.from(JSON.stringify(value), "utf8"), "application/json; charset=utf-8");
}

function findPetDeck(slug) {
  const subscription = database.prepare("SELECT id, name, root_hash, created_at, updated_at FROM subscriptions WHERE name = ?")
    .get(`trainer:${slug}`);
  const deck = readJsonFile(petDeckPath(slug));
  if (!subscription || !deck) return null;
  return { slug, subscription, deck };
}

function petCards(slug) {
  const prefix = `/trainer/decks/${slug}/cards/`;
  const rows = database.prepare("SELECT path FROM files WHERE path LIKE ? ORDER BY path").all(`${prefix}%`);
  return rows.map((row) => {
    if (!row.path.startsWith(prefix) || !row.path.endsWith(".json") || row.path.slice(prefix.length).includes("/")) return null;
    const card = readJsonFile(row.path);
    if (!card) return null;
    const id = card.id || row.path.slice(prefix.length, -5);
    return { ...card, id, path: undefined };
  }).filter(Boolean).sort((left, right) => (Number(left.position) || 0) - (Number(right.position) || 0));
}

function deckCardsPage(slug, offset, limit) {
  const prefix = `/trainer/decks/${slug}/cards/`;
  const rows = database.prepare("SELECT path FROM files WHERE path LIKE ? ORDER BY path").all(`${prefix}%`);
  const cards = rows.map((row) => {
    if (!row.path.endsWith(".json") || row.path.slice(prefix.length).includes("/")) return null;
    const card = readJsonFile(row.path);
    if (!card) return null;
    return { ...card, id: card.id || row.path.slice(prefix.length, -5), path: row.path };
  }).filter(Boolean).sort((a, b) => {
    const position = Number(a.position) - Number(b.position);
    return Number.isFinite(position) && position !== 0 ? position : a.path.localeCompare(b.path);
  });
  return {
    total: cards.length,
    offset,
    limit,
    hasMore: offset + limit < cards.length,
    cards: cards.slice(offset, offset + limit),
  };
}

function studyCardsPage(slug, dueIds, knownIds, freshLimit) {
  const cards = petCards(slug);
  const byId = new Map(cards.map((card) => [String(card.id), card]));
  const due = [];
  const dueSet = new Set();
  for (const rawId of dueIds) {
    const card = byId.get(String(rawId));
    if (card && !dueSet.has(card.id)) {
      due.push(card);
      dueSet.add(card.id);
    }
  }
  const known = new Set(knownIds.map((id) => String(id)));
  const fresh = cards
    .filter((card) => !known.has(String(card.id)) && !dueSet.has(card.id))
    .slice(0, freshLimit);
  return { cards: [...due, ...fresh], dueCount: due.length, freshCount: fresh.length };
}

function pronunciationText(value) {
  let text = String(value || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(^|\s)\/[^/\r\n]{1,120}\/(?!\w)/gu, "$1 ")
    .replace(/(^|\s)\[[^\]\r\n]{1,120}\](?!\w)/gu, "$1 ")
    .replace(/(^|\n)\s*(?:транскрипция|transcription|ipa)\s*:\s*[^\n]*/giu, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return text;
}

function petApiDocumentation() {
  return {
    api: "trainer-pet-api",
    version: 1,
    authentication: "Authorization: Bearer <TRAINER_PET_API_TOKEN>",
    proposals: {
      mutatingRequests: "POST, PATCH and DELETE create pending proposals and do not change data immediately",
      list: "GET /api/v2/proposals",
      approve: "POST /api/v2/proposals/{id}/approve",
      reject: "POST /api/v2/proposals/{id}/reject",
    },
    endpoints: [
      { method: "GET", path: "/api/pet/v1/health", purpose: "check API" },
      { method: "GET", path: "/api/pet/v1/decks", purpose: "list decks" },
      { method: "POST", path: "/api/pet/v1/decks", purpose: "create deck proposal", body: { slug: "angl", name: "English", description: "", settings: {} } },
      { method: "GET", path: "/api/pet/v1/decks/{slug}", purpose: "get deck" },
      { method: "PATCH", path: "/api/pet/v1/decks/{slug}", purpose: "update deck and settings" },
      { method: "DELETE", path: "/api/pet/v1/decks/{slug}", purpose: "delete deck" },
      { method: "GET", path: "/api/pet/v1/decks/{slug}/cards", purpose: "list all cards" },
      { method: "GET", path: "/api/pet/v1/decks/{slug}/cards/search?q=word&field=all&limit=20&offset=0", purpose: "server-side search; returns only matches" },
      { method: "POST", path: "/api/pet/v1/decks/{slug}/cards", purpose: "create card proposal", body: { id: "optional-id", front: "word", back: "translation", position: 12.5 } },
      { method: "GET", path: "/api/pet/v1/decks/{slug}/cards/{id}", purpose: "get one card" },
      { method: "PATCH", path: "/api/pet/v1/decks/{slug}/cards/{id}", purpose: "update complete card" },
      { method: "DELETE", path: "/api/pet/v1/decks/{slug}/cards/{id}", purpose: "delete card" },
      { method: "PATCH", path: "/api/pet/v1/decks/{slug}/cards/{id}/settings", purpose: "update card settings" },
      { method: "POST", path: "/api/pet/v1/decks/{slug}/cards/reorder", purpose: "replace complete order", body: { orderedIds: ["id-1", "id-2"] } },
    ],
    rules: [
      "Search before creating when a duplicate is possible.",
      "Use the returned card id and position; positions may be fractional.",
      "reorder_cards.orderedIds must contain every card id exactly once.",
      "Approve a pending proposal only after the user confirms it.",
    ],
  };
}

function petNotFound(response, message) {
  sendJson(response, 404, { error: message });
}

function isApplyingPetProposal(request) {
  return request.headers?.["x-pet-apply"] === "1";
}

function createPetProposal(operation, preview, response) {
  const id = `proposal_${crypto.randomUUID()}`;
  const timestamp = now();
  database.prepare(`
    INSERT INTO pet_proposals(id, operation_json, preview_json, status, created_at)
    VALUES (?, ?, ?, 'pending', ?)
  `).run(id, JSON.stringify(operation), JSON.stringify(preview), timestamp);
  sendJson(response, 202, {
    ok: true,
    proposalId: id,
    status: "pending",
    preview,
    message: "Изменение сохранено как предложение и ждёт подтверждения",
  });
}

function proposalView(row) {
  return {
    id: row.id,
    status: row.status,
    preview: JSON.parse(row.preview_json),
    createdAt: row.created_at,
    ...(row.reviewed_at ? { reviewedAt: row.reviewed_at } : {}),
    ...(row.error ? { error: row.error } : {}),
  };
}

function listPetProposals(response) {
  const rows = database.prepare(`
    SELECT id, preview_json, status, created_at, reviewed_at, error
    FROM pet_proposals ORDER BY created_at DESC LIMIT 200
  `).all();
  sendJson(response, 200, { proposals: rows.map(proposalView) });
}

async function applyPetProposal(id, response) {
  const row = database.prepare("SELECT * FROM pet_proposals WHERE id = ?").get(id);
  if (!row) {
    sendJson(response, 404, { error: "Proposal not found" });
    return;
  }
  if (row.status !== "pending") {
    sendJson(response, 409, { error: `Proposal is already ${row.status}`, proposal: proposalView(row) });
    return;
  }
  const operation = JSON.parse(row.operation_json);
  const body = operation.body === undefined ? "" : JSON.stringify(operation.body);
  const internalRequest = {
    method: operation.method,
    headers: { "x-pet-apply": "1" },
    async *[Symbol.asyncIterator]() {
      if (body) yield Buffer.from(body, "utf8");
    },
  };
  let statusCode = 500;
  let responseBody = "";
  const internalResponse = {
    writeHead(status) { statusCode = status; },
    end(value) { responseBody = value ? value.toString() : ""; },
  };
  try {
    await handlePetApi(internalRequest, internalResponse, new URL(`http://localhost${operation.path}`));
    if (statusCode < 200 || statusCode >= 300) {
      throw new Error(responseBody || `Pet API returned ${statusCode}`);
    }
    database.prepare("UPDATE pet_proposals SET status = 'approved', reviewed_at = ? WHERE id = ?").run(now(), id);
    sendJson(response, 200, { ok: true, proposalId: id, status: "approved", result: responseBody ? JSON.parse(responseBody) : null });
  } catch (error) {
    database.prepare("UPDATE pet_proposals SET status = 'failed', reviewed_at = ?, error = ? WHERE id = ?")
      .run(now(), error.message, id);
    sendJson(response, 500, { error: error.message, proposalId: id, status: "failed" });
  }
}

function rejectPetProposal(id, response) {
  const row = database.prepare("SELECT * FROM pet_proposals WHERE id = ?").get(id);
  if (!row) {
    sendJson(response, 404, { error: "Proposal not found" });
    return;
  }
  if (row.status !== "pending") {
    sendJson(response, 409, { error: `Proposal is already ${row.status}`, proposal: proposalView(row) });
    return;
  }
  database.prepare("UPDATE pet_proposals SET status = 'rejected', reviewed_at = ? WHERE id = ?").run(now(), id);
  sendJson(response, 200, { ok: true, proposalId: id, status: "rejected" });
}

async function createPetDeck(payload, response) {
  const slug = petSlug(payload?.slug);
  const name = typeof payload?.name === "string" ? payload.name.trim() : "";
  if (!name) {
    sendJson(response, 400, { error: "name is required" });
    return;
  }
  if (findPetDeck(slug) || database.prepare("SELECT 1 FROM subscriptions WHERE name = ?").get(`trainer:${slug}`)) {
    sendJson(response, 409, { error: "Deck already exists" });
    return;
  }
  const subscriptionName = `trainer:${slug}`;
  const subscriptionId = `sub_${crypto.randomUUID()}`;
  const timestamp = now();
  const pattern = `/trainer/decks/${slug}/**`;
  database.transaction(() => {
    database.prepare("INSERT INTO subscriptions(id, name, created_at, updated_at) VALUES (?, ?, ?, ?)")
      .run(subscriptionId, subscriptionName, timestamp, timestamp);
    database.prepare("INSERT INTO subscription_patterns(subscription_id, pattern) VALUES (?, ?)")
      .run(subscriptionId, pattern);
  })();
  recalculateSubscription(subscriptionId);
  try {
    const deck = {
      name,
      description: typeof payload.description === "string" ? payload.description : "",
      settings: payload.settings && typeof payload.settings === "object" ? payload.settings : {},
    };
    await writeJsonFile(petDeckPath(slug), deck);
    sendJson(response, 201, { ok: true, slug, subscriptionName, deck });
  } catch (error) {
    database.prepare("DELETE FROM subscriptions WHERE id = ?").run(subscriptionId);
    throw error;
  }
}

async function handlePetApi(request, response, url) {
  const parts = url.pathname.split("/").filter(Boolean).slice(3); // api / pet / v1
  if (request.method === "GET" && parts.length === 1 && parts[0] === "docs") {
    sendJson(response, 200, petApiDocumentation());
    return;
  }
  if (request.method === "GET" && parts.length === 1 && parts[0] === "health") {
    sendJson(response, 200, { ok: true, service: "trainer-pet-api", version: 1 });
    return;
  }
  if (parts.length === 1 && parts[0] === "decks" && request.method === "GET") {
    const rows = database.prepare("SELECT name, root_hash, created_at, updated_at FROM subscriptions WHERE name LIKE 'trainer:%' ORDER BY name").all();
    const decks = rows.map((row) => {
      const slug = row.name.slice("trainer:".length);
      const deck = readJsonFile(petDeckPath(slug));
      return deck ? { slug, subscriptionName: row.name, ...deck, rootHash: row.root_hash, createdAt: row.created_at, updatedAt: row.updated_at } : null;
    }).filter(Boolean);
    sendJson(response, 200, { decks });
    return;
  }
  if (parts.length === 1 && parts[0] === "decks" && request.method === "POST") {
    const payload = await readJsonBody(request);
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "POST", path: url.pathname, body: payload },
        { action: "create_deck", slug: payload?.slug, name: payload?.name, changes: payload },
        response,
      );
      return;
    }
    await createPetDeck(payload, response);
    return;
  }
  if (parts[0] !== "decks" || !parts[1]) {
    sendJson(response, 404, { error: "Pet API route not found" });
    return;
  }
  const slug = petSlug(decodeURIComponent(parts[1]));
  const found = findPetDeck(slug);
  if (!found) {
    petNotFound(response, "Deck not found");
    return;
  }
  if (parts.length === 2 && request.method === "GET") {
    sendJson(response, 200, { slug, subscriptionName: found.subscription.name, ...found.deck, rootHash: found.subscription.root_hash });
    return;
  }
  if (parts.length === 2 && request.method === "PATCH") {
    const payload = await readJsonBody(request);
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "PATCH", path: url.pathname, body: payload },
        { action: "update_deck", slug, changes: payload },
        response,
      );
      return;
    }
    const next = { ...found.deck };
    if (typeof payload.name === "string") next.name = payload.name.trim();
    if (typeof payload.description === "string") next.description = payload.description;
    if (payload.settings && typeof payload.settings === "object" && !Array.isArray(payload.settings)) {
      next.settings = { ...(found.deck.settings || {}), ...payload.settings };
    }
    await writeJsonFile(petDeckPath(slug), next);
    sendJson(response, 200, { ok: true, slug, deck: next });
    return;
  }
  if (parts.length === 3 && parts[2] === "settings" && request.method === "GET") {
    sendJson(response, 200, { slug, settings: found.deck.settings || {} });
    return;
  }
  if (parts.length === 3 && parts[2] === "settings" && request.method === "PATCH") {
    const payload = await readJsonBody(request);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      sendJson(response, 400, { error: "settings must be an object" });
      return;
    }
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "PATCH", path: url.pathname, body: payload },
        { action: "update_deck_settings", slug, changes: payload },
        response,
      );
      return;
    }
    const next = { ...found.deck, settings: { ...(found.deck.settings || {}), ...payload } };
    await writeJsonFile(petDeckPath(slug), next);
    sendJson(response, 200, { ok: true, slug, settings: next.settings });
    return;
  }
  if (parts.length === 2 && request.method === "DELETE") {
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "DELETE", path: url.pathname },
        { action: "delete_deck", slug },
        response,
      );
      return;
    }
    const files = database.prepare("SELECT path FROM files WHERE path LIKE ?").all(`/trainer/decks/${slug}/%`);
    for (const file of files) deleteStoredFile(file.path);
    database.prepare("DELETE FROM subscriptions WHERE name = ?").run(`trainer:${slug}`);
    sendJson(response, 200, { ok: true, slug, deleted: true });
    return;
  }
  if (parts[2] === "cards" && parts.length === 3 && request.method === "GET") {
    sendJson(response, 200, { slug, cards: petCards(slug) });
    return;
  }
  if (parts[2] === "cards" && parts.length === 3 && request.method === "POST") {
    const payload = await readJsonBody(request);
    if (typeof payload.front !== "string" || typeof payload.back !== "string") {
      sendJson(response, 400, { error: "front and back are required" });
      return;
    }
    const cards = petCards(slug);
    const id = petCardId(payload.id);
    if (cards.some((card) => card.id === id)) {
      sendJson(response, 409, { error: "Card already exists" });
      return;
    }
    const position = payload.position === undefined ? (cards.length ? Number(cards[cards.length - 1].position) + 1 : 0) : Number(payload.position);
    if (!Number.isFinite(position)) {
      sendJson(response, 400, { error: "position must be a finite number" });
      return;
    }
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "POST", path: url.pathname, body: payload },
        { action: "create_card", slug, changes: payload },
        response,
      );
      return;
    }
    const card = { ...payload, id, position };
    delete card.path;
    await writePetCard(slug, id, card);
    sendJson(response, 201, { ok: true, card });
    return;
  }
  if (parts[2] === "cards" && parts[3] === "search" && request.method === "GET") {
    const query = String(url.searchParams.get("q") || "").trim().toLocaleLowerCase("en-US");
    if (!query) {
      sendJson(response, 400, { error: "q is required" });
      return;
    }
    const requestedLimit = Number(url.searchParams.get("limit") || 20);
    const requestedOffset = Number(url.searchParams.get("offset") || 0);
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 20;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    const field = url.searchParams.get("field") || "all";
    if (!["all", "front", "back"].includes(field)) {
      sendJson(response, 400, { error: "field must be all, front or back" });
      return;
    }
    const prefix = `/trainer/decks/${slug}/cards/`;
    const rows = database.prepare("SELECT path FROM files WHERE path LIKE ? ORDER BY path").all(`${prefix}%`);
    const matches = [];
    for (const row of rows) {
      if (!row.path.endsWith(".json") || row.path.slice(prefix.length).includes("/")) continue;
      const card = readJsonFile(row.path);
      if (!card) continue;
      const front = String(card.front || "");
      const back = String(card.back || "");
      const haystack = field === "front" ? front : field === "back" ? back : `${front}\n${back}`;
      if (!haystack.toLocaleLowerCase("en-US").includes(query)) continue;
      matches.push({ ...card, id: card.id || row.path.slice(prefix.length, -5) });
    }
    sendJson(response, 200, {
      slug,
      query,
      field,
      total: matches.length,
      offset,
      limit,
      hasMore: offset + limit < matches.length,
      cards: matches.slice(offset, offset + limit),
    });
    return;
  }
  if (parts[2] === "cards" && parts[3] === "reorder" && request.method === "POST") {
    const payload = await readJsonBody(request);
    if (!Array.isArray(payload.orderedIds)) {
      sendJson(response, 400, { error: "orderedIds must be an array" });
      return;
    }
    const cards = petCards(slug);
    const byId = new Map(cards.map((card) => [card.id, card]));
    if (payload.orderedIds.length !== cards.length || payload.orderedIds.some((id) => !byId.has(id))) {
      sendJson(response, 400, { error: "orderedIds must contain every card exactly once" });
      return;
    }
    if (!isApplyingPetProposal(request)) {
      createPetProposal(
        { method: "POST", path: url.pathname, body: payload },
        { action: "reorder_cards", slug, orderedIds: payload.orderedIds },
        response,
      );
      return;
    }
    for (const [index, id] of payload.orderedIds.entries()) {
      const card = byId.get(id);
      await writePetCard(slug, id, { ...card, position: index });
    }
    sendJson(response, 200, { ok: true, cards: petCards(slug) });
    return;
  }
  if (parts[2] === "cards" && parts[3]) {
    const id = petCardId(decodeURIComponent(parts[3]));
    const cardPath = petCardPath(slug, id);
    const existing = readJsonFile(cardPath);
    if (!existing) {
      petNotFound(response, "Card not found");
      return;
    }
    if (parts.length === 5 && parts[4] === "settings" && request.method === "PATCH") {
      const payload = await readJsonBody(request);
      const next = { ...existing, id };
      for (const field of ["showFirst", "answerMode", "srsEnabled", "speakFront", "speakBack"]) {
        if (Object.prototype.hasOwnProperty.call(payload, field)) next[field] = payload[field];
      }
      if (!isApplyingPetProposal(request)) {
        createPetProposal(
          { method: "PATCH", path: url.pathname, body: payload },
          { action: "update_card_settings", slug, cardId: id, changes: payload },
          response,
        );
        return;
      }
      const saved = await writePetCard(slug, id, next, existing);
      sendJson(response, 200, { ok: true, card: saved });
      return;
    }
    if (parts.length === 4 && request.method === "GET") {
      sendJson(response, 200, { card: existing });
      return;
    }
    if (parts.length === 4 && request.method === "PATCH") {
      const payload = await readJsonBody(request);
      if (!isApplyingPetProposal(request)) {
        createPetProposal(
          { method: "PATCH", path: url.pathname, body: payload },
          { action: "update_card", slug, cardId: id, changes: payload },
          response,
        );
        return;
      }
      const next = { ...existing, ...payload, id };
      delete next.path;
      if (next.position !== undefined && !Number.isFinite(Number(next.position))) {
        sendJson(response, 400, { error: "position must be a finite number" });
        return;
      }
      if (next.position !== undefined) next.position = Number(next.position);
      const saved = await writePetCard(slug, id, next, existing);
      sendJson(response, 200, { ok: true, card: saved });
      return;
    }
    if (parts.length === 4 && request.method === "DELETE") {
      if (!isApplyingPetProposal(request)) {
        createPetProposal(
          { method: "DELETE", path: url.pathname },
          { action: "delete_card", slug, cardId: id },
          response,
        );
        return;
      }
      deleteStoredFile(cardPath);
      sendJson(response, 200, { ok: true, id, deleted: true });
      return;
    }
  }
  sendJson(response, 404, { error: "Pet API route not found" });
}

async function generateCardAudio(request, response, slug, id) {
  const existing = readJsonFile(petCardPath(slug, id));
  if (!existing) {
    sendJson(response, 404, { error: "Card not found" });
    return;
  }
  const payload = await readJsonBody(request);
  const side = payload.side === "back" ? "back" : "front";
  const sourceText = typeof payload.text === "string" && payload.text.trim() ? payload.text.trim() : String(existing[side] || "").trim();
  const text = pronunciationText(sourceText);
  if (!text) {
    sendJson(response, 400, { error: `${side} text is empty` });
    return;
  }
  const voice = typeof payload.voice === "string" && /^[a-z0-9_-]{1,80}$/i.test(payload.voice) ? payload.voice : "en_US-lessac-medium";
  const deck = readJsonFile(petDeckPath(slug));
  const requestedRate = Number(deck?.settings?.speechRate);
  const speechRate = Number.isFinite(requestedRate) ? Math.min(2, Math.max(0.5, requestedRate)) : 1;
  const sourceHash = crypto.createHash("sha256").update(`${voice}\n${speechRate}\n${text}`, "utf8").digest("hex");
  const audioField = `audio${side[0].toUpperCase()}${side.slice(1)}`;
  const sourceHashField = `${audioField}SourceHash`;
  if (existing[audioField] && existing[sourceHashField] === sourceHash) {
    const stored = database.prepare("SELECT blob_hash FROM files WHERE path = ?").get(existing[audioField]);
    if (stored && fs.existsSync(blobPath(stored.blob_hash))) {
      sendJson(response, 200, { ok: true, id, side, audioPath: existing[audioField], card: existing });
      return;
    }
  }
  const result = await fetch(TRAINER_TTS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice, length_scale: 1 / speechRate }),
  });
  if (!result.ok) {
    const details = await result.text().catch(() => "");
    sendJson(response, 502, { error: "TTS provider error", details: details.slice(0, 500) });
    return;
  }
  const audioPath = petCardAudioPath(slug, id, side).replace(/\.mp3$/, ".wav");
  await storeBuffer(audioPath, Buffer.from(await result.arrayBuffer()), "audio/wav");
  const next = { ...existing, [audioField]: audioPath, [sourceHashField]: sourceHash };
  await writeJsonFile(petCardPath(slug, id), next);
  sendJson(response, 200, { ok: true, id, side, audioPath, card: next });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (request.method === "GET" && url.pathname === "/api/v2/proposals") {
      listPetProposals(response);
      return;
    }
    const proposalMatch = url.pathname.match(/^\/api\/v2\/proposals\/([^/]+)\/(approve|reject)$/);
    if (proposalMatch && request.method === "POST") {
      const proposalId = decodeURIComponent(proposalMatch[1]);
      if (proposalMatch[2] === "approve") await applyPetProposal(proposalId, response);
      else rejectPetProposal(proposalId, response);
      return;
    }
    if (url.pathname.startsWith("/api/pet/v1/")) {
      if (!PET_API_TOKEN) {
        sendJson(response, 503, { error: "Pet API token is not configured" });
        return;
      }
      const authorization = request.headers.authorization || "";
      const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
      if (suppliedToken !== PET_API_TOKEN) {
        sendJson(response, 401, { error: "Invalid pet API token" });
        return;
      }
      await handlePetApi(request, response, url);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v2/health") {
      sendJson(response, 200, { ok: true, service: "trainer-v2" });
      return;
    }
    const cardsPageMatch = url.pathname.match(/^\/api\/v2\/decks\/([A-Za-z0-9][A-Za-z0-9_-]{0,80})\/cards$/);
    if (cardsPageMatch && request.method === "GET") {
      const slug = cardsPageMatch[1];
      const requestedLimit = Number(url.searchParams.get("limit") || 50);
      const requestedOffset = Number(url.searchParams.get("offset") || 0);
      const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
      const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
      sendJson(response, 200, { slug, ...deckCardsPage(slug, offset, limit) });
      return;
    }
    const studyCardsMatch = url.pathname.match(/^\/api\/v2\/decks\/([A-Za-z0-9][A-Za-z0-9_-]{0,80})\/study-cards$/);
    if (studyCardsMatch && request.method === "POST") {
      const slug = studyCardsMatch[1];
      const payload = await readJsonBody(request);
      const dueIds = Array.isArray(payload?.dueIds) ? payload.dueIds.map(String).slice(0, 1000) : [];
      const knownIds = Array.isArray(payload?.knownIds) ? payload.knownIds.map(String) : [];
      const requestedFresh = Number(payload?.freshLimit);
      const freshLimit = Number.isInteger(requestedFresh) ? Math.min(Math.max(requestedFresh, 1), 100) : 50;
      if (!findPetDeck(slug)) {
        sendJson(response, 404, { error: "Колода не найдена" });
        return;
      }
      sendJson(response, 200, { slug, ...studyCardsPage(slug, dueIds, knownIds, freshLimit) });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/v2/files/hash") {
      getFileHash(logicalPath(url), response);
      return;
    }
    const audioMatch = url.pathname.match(/^\/api\/v2\/decks\/([A-Za-z0-9][A-Za-z0-9_-]{0,80})\/cards\/([^/]+)\/audio$/);
    if (audioMatch && request.method === "POST") {
      await generateCardAudio(request, response, audioMatch[1], decodeURIComponent(audioMatch[2]));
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
