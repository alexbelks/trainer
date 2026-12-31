import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../client/app.js", import.meta.url), "utf8");
const section = (start, end) => app.slice(app.indexOf(start), app.indexOf(end));
const code = section("function stopStudyAudio(", "function maybePlayStudyAudio(")
  + section("function normalizeStudyAnswer(", 'const STUDY_TIMING_STORAGE_KEY')
  + section('studyCard.addEventListener("click", async', 'studyCard.addEventListener("submit"');

function fixture({ enabled = true, fail = false } = {}) {
  const audios = [];
  const grades = [];
  const messages = [];
  const handlers = {};
  const documentHandlers = {};
  const buttons = [0, 0.5, 0.75, 1].map((quality) => ({
    dataset: { studyQuality: String(quality) },
    setAttribute(name, value) { this[name] = value; },
  }));
  const card = { id: "one", back: "correct", speakBack: enabled };
  class FakeAudio {
    constructor() { this.paused = true; this.ended = false; this.listeners = new Map(); audios.push(this); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); }
    async play() { if (fail) throw new Error("play failed"); this.paused = false; }
    pause() { this.paused = true; this.listeners.get("pause")?.(); }
    end() { this.ended = true; this.listeners.get("ended")?.(); }
  }
  const context = vm.createContext({
    studyAudioRequest: 0, studySession: 1, currentDeckSlug: "test",
    studyCards: [card], studyAnswerSubmitting: false, studyAnswerFeedback: "", studyPendingQuality: null,
    studyGradeInProgress: false, studyRevealed: false, studyDirection: "front", studyAnswerStartedAt: Date.now(),
    studyWorkspace: { hidden: false }, document: { addEventListener: (name, callback) => { documentHandlers[name] = callback; } },
    studyCard: { addEventListener: (name, callback) => { handlers[name] = callback; }, querySelector: () => null, querySelectorAll: () => buttons },
    Audio: FakeAudio,
    TrainerAudio: {
      active: null,
      async play() { const audio = new FakeAudio(); this.active = audio; await audio.play(); },
      stop() { if (this.active && !this.active.paused) this.active.pause(); this.active = null; },
    },
    fetch: async () => ({ ok: true, json: async () => ({ audioPath: "/audio.wav" }) }),
    renderStudyCard() {}, attachStudyAudioButtons() {},
    showToast: (message) => messages.push(message),
    gradeStudyCard: async (quality) => grades.push(quality),
    studyAnswerQuality: () => 0.75,
    setTimeout: (callback) => callback(),
  });
  vm.runInContext(code, context);
  return { context, card, audios, grades, messages, handlers, documentHandlers, buttons };
}

test("correct answer stays visible after audio until the user continues", async () => {
  const { context, card, audios, grades, documentHandlers } = fixture();
  await context.completeTypedStudyAnswer(card, 0.75, "back");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(context.studyRevealed, true);
  assert.equal(context.studyPendingQuality, 0.75);
  assert.equal(audios.length, 1);
  assert.deepEqual(grades, []);
  audios[0].end();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(grades, []);
  await documentHandlers.click({ target: { closest: () => null } });
  assert.deepEqual(grades, [0.75]);
});

test("leaving study stops playback without grading another card", async () => {
  const { context, card, audios, grades } = fixture();
  await context.completeTypedStudyAnswer(card, 1, "back");
  await new Promise((resolve) => setImmediate(resolve));
  context.stopStudyAudio();
  context.studySession += 1;
  assert.equal(audios[0].paused, true);
  assert.deepEqual(grades, []);
});

test("disabled or failed audio leaves answer awaiting confirmation", async () => {
  for (const options of [{ enabled: false }, { fail: true }]) {
    const { context, card, grades, messages } = fixture(options);
    await context.completeTypedStudyAnswer(card, 0.5, "back");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(context.studyRevealed, true);
    assert.deepEqual(grades, []);
    assert.equal(context.studyPendingQuality, 0.5);
    assert.equal(messages.length, options.fail ? 1 : 0);
  }
});

test("incorrect input selects forgotten; the user can change and confirm the grade", async () => {
  const { context, audios, grades, handlers, documentHandlers, buttons } = fixture();
  const input = { value: "wrong", closest: () => input };
  handlers.input({ target: input });
  assert.equal(context.studyRevealed, false);
  let prevented = false;
  handlers.keydown({ target: input, key: "Enter", preventDefault: () => { prevented = true; } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(prevented, true);
  assert.equal(context.studyRevealed, true);
  assert.equal(context.studyAnswerSubmitting, false);
  assert.equal(context.studyAnswerFeedback, "incorrect");
  assert.equal(context.studyPendingQuality, 0);
  assert.deepEqual(grades, []);
  audios[0].end();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(grades, []);
  const grade = buttons[1];
  const gradeTarget = { closest: (selector) => selector === "[data-study-quality]" ? grade : null };
  await handlers.click({ target: gradeTarget });
  assert.equal(context.studyPendingQuality, 0.5);
  assert.equal(grade["aria-pressed"], "true");
  await documentHandlers.click({ target: { closest: () => grade } });
  assert.deepEqual(grades, []);
  await documentHandlers.click({ target: { closest: () => null } });
  assert.deepEqual(grades, [0.5]);
});

test("correct input automatically selects a grade without advancing", async () => {
  const { context, audios, grades, handlers } = fixture();
  const input = { value: "correct", closest: () => input };
  handlers.input({ target: input });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(grades, []);
  audios[0].end();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(context.studyPendingQuality, 0.75);
  assert.deepEqual(grades, []);
});
