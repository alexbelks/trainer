import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../client/audio-player.js", import.meta.url), "utf8");

function fixture() {
  const handlers = {};
  const contexts = [];
  const sources = [];
  class FakeContext {
    constructor() { this.state = "suspended"; this.sampleRate = 44100; this.destination = {}; contexts.push(this); }
    resume() { this.state = "running"; this.resumeCalls = (this.resumeCalls || 0) + 1; return Promise.resolve(); }
    createBuffer() { return { silent: true }; }
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      sources.push(source);
      return source;
    }
    async decodeAudioData(data) { return { data }; }
  }
  const window = {
    AudioContext: FakeContext,
    document: { addEventListener: (type, callback) => { handlers[type] = callback; } },
  };
  const context = vm.createContext({ window, fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }), setTimeout });
  vm.runInContext(code, context);
  return { window, context, handlers, contexts, sources };
}

test("audio unlocks during a touch before downloading and playing speech", async () => {
  const { window, handlers, contexts, sources } = fixture();
  assert.equal(contexts.length, 0);
  handlers.touchend();
  assert.equal(contexts[0].resumeCalls, 1);
  assert.equal(sources[0].started, true);
  assert.equal(sources[0].buffer.silent, true);
  await window.TrainerAudio.play("/audio.wav");
  assert.equal(sources.length, 2);
  assert.equal(sources[1].started, true);
  window.TrainerAudio.stop();
  assert.equal(sources[1].stopped, true);
});

test("stopping during a download prevents stale speech from playing", async () => {
  const { window, context, handlers, sources } = fixture();
  handlers.touchend();
  let resolveResponse;
  context.fetch = () => new Promise((resolve) => { resolveResponse = resolve; });
  const pending = window.TrainerAudio.play("/audio.wav");
  window.TrainerAudio.stop();
  resolveResponse({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
  await pending;
  assert.equal(sources.length, 1);
});

test("a new gesture resumes audio after the browser interrupts it", async () => {
  const { window, handlers, contexts, sources } = fixture();
  handlers.touchend();
  contexts[0].state = "interrupted";
  handlers.touchend();
  assert.equal(contexts[0].resumeCalls, 2);
  await window.TrainerAudio.play("/audio.wav");
  assert.equal(sources.at(-1).started, true);
});
