import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

test("conditional blob writes preserve concurrent updates", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "trainer-sync-test-"));
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const server = spawn(process.execPath, [fileURLToPath(new URL("../server.js", import.meta.url))], {
    env: { ...process.env, TRAINER_V2_DATABASE: path.join(directory, "data.db"), TRAINER_V2_BLOB_ROOT: path.join(directory, "blobs"), TRAINER_V2_PORT: String(port), TRAINER_V2_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill();
      await new Promise((resolve) => server.once("exit", resolve));
    }
    await rm(directory, { recursive: true, force: true });
  });
  let errors = "";
  server.stderr.on("data", (data) => { errors += data; });
  await Promise.race([
    new Promise((resolve) => server.stdout.once("data", resolve)),
    new Promise((_, reject) => server.once("exit", () => reject(new Error(`Server failed: ${errors}`)))),
    new Promise((_, reject) => setTimeout(() => reject(new Error("Server startup timed out")), 10000).unref()),
  ]);
  const url = `http://127.0.0.1:${port}/api/v2/files?path=%2Ftrainer%2Fdecks%2Ftest%2Fstudy-state.json`;
  const missing = await fetch(url);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("x-trainer-conditional-write"), "1");
  const put = (body, headers) => fetch(url, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  assert.equal((await put({ cardStates: { a: { n: 1 } } }, { "if-none-match": "*" })).status, 201);
  assert.equal((await put({ cardStates: {} }, { "if-none-match": "*" })).status, 412);
  const original = await fetch(url);
  const etag = original.headers.get("etag");
  const responses = await Promise.all([
    put({ cardStates: { a: { n: 2 } } }, { "if-match": etag }),
    put({ cardStates: { a: { n: 3 } } }, { "if-match": etag }),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 412]);
  const saved = await (await fetch(url)).json();
  assert.ok([2, 3].includes(saved.cardStates.a.n));

  const app = await readFile(new URL("../client/app.js", import.meta.url), "utf8");
  const helpers = app.slice(app.indexOf("function studyStatePath("), app.indexOf("function buildStudyQueue("));
  function client(cardStates) {
    let local = { cardStates };
    const context = {
      fetch: (relative, options) => fetch(`http://127.0.0.1:${port}${relative}`, options),
      TrainerSyncState: {
        get: async () => structuredClone(local),
        set: async (_slug, values) => { local = { ...local, ...structuredClone(values) }; },
      },
      console,
    };
    vm.runInNewContext(helpers, context);
    return context;
  }
  const first = client({ b: { n: 4, last: 100 } });
  const second = client({ c: { n: 5, last: 200 } });
  await Promise.all([
    first.saveRemoteStudyState("test", { b: { n: 4, last: 100 } }),
    second.saveRemoteStudyState("test", { c: { n: 5, last: 200 } }),
  ]);
  const merged = await (await fetch(url)).json();
  assert.equal(merged.cardStates.b.n, 4);
  assert.equal(merged.cardStates.c.n, 5);
  assert.ok(merged.cardStates.a);
  const restored = await client({}).loadRemoteStudyState("test");
  assert.deepEqual(Object.keys(restored.cardStates).sort(), ["a", "b", "c"]);

  let writes = 0;
  const oldServer = {
    fetch: async (_url, options) => {
      if (options?.method === "PUT") writes += 1;
      return new Response(JSON.stringify({ cardStates: {} }), { status: 200, headers: { etag: '"old"' } });
    },
    TrainerSyncState: { get: async () => ({ cardStates: { local: { n: 1, last: 1 } } }) },
  };
  vm.runInNewContext(helpers, oldServer);
  await assert.rejects(oldServer.saveRemoteStudyState("test", {}), /обновить/);
  assert.equal(writes, 0);
});
