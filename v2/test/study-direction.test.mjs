import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const app = await readFile(new URL("../client/app.js", import.meta.url), "utf8");
const section = (start, end) => app.slice(app.indexOf(start), app.indexOf(end));
const directionCode = section("function effectiveStudyAnswerMode(", "function normalizeStudyAnswer(");
const settingsCode = section("function applyCardDeckSettings(", "async function saveNewCard(");
const saveCode = section("async function saveStudyCardEdit(", "function attachStudyAudioButtons(");

test("first side follows card or deck settings independently of answer mode", () => {
  const context = vm.createContext({ studySettings: { showFirst: "back", answerMode: "front-for-back" }, DEFAULT_DECK_SETTINGS: { showFirst: "random" } });
  vm.runInContext(directionCode, context);
  for (const answerMode of ["front-for-back", "back-for-front", "both", "none"]) {
    assert.equal(context.chooseStudyDirection({ showFirst: "front", answerMode }), "front");
    assert.equal(context.chooseStudyDirection({ showFirst: "back", answerMode }), "back");
    assert.equal(context.chooseStudyDirection({ answerMode }), "back");
  }
  assert.equal(context.chooseStudyDirection({ showFirst: "deck" }), "back");
});

test("saving first-side changes immediately updates the study card and inheritance", async () => {
  let saved;
  const card = { id: "1", front: "word", back: "translation", showFirst: "front", answerMode: "front-for-back", path: "/card.json" };
  const context = vm.createContext({
    studySettings: { showFirst: "back", answerMode: "both" }, DEFAULT_DECK_SETTINGS: { showFirst: "random" },
    studyCards: [card], visibleCards: [card], studyDirection: "front", studyRevealed: true, studyAudioKey: "old", currentDeckSlug: "test",
    FormData: class { constructor(form) { return form.values; } },
    fetch: async (_url, request) => { saved = JSON.parse(request.body); return { ok: true, json: async () => ({}) }; },
    renderStudyCard() {}, attachStudyAudioButtons() {}, showToast() {}, stopStudyAudio() {},
  });
  vm.runInContext(directionCode + settingsCode + saveCode, context);
  const values = new Map([["front", "word"], ["back", "translation"], ["showFirst", "deck"], ["answerMode", "deck"]]);
  await context.saveStudyCardEdit({ dataset: { cardId: "1" }, values });
  assert.equal(context.studyDirection, "back");
  assert.equal(context.studyRevealed, false);
  assert.equal(context.studyCards[0].showFirst, undefined);
  assert.equal(context.studyCards[0].answerMode, undefined);
  assert.equal(context.visibleCards[0].showFirst, undefined);
  assert.equal(saved.showFirst, undefined);
  assert.equal(context.chooseStudyDirection(context.studyCards[0]), "back");
});
