const els = {
  settings: document.querySelector("#settings"),
  settingsToggle: document.querySelector("#settings-toggle"),
  deckSelect: document.querySelector("#deck-select"),
  deckEyebrow: document.querySelector("#deck-eyebrow"),
  mathSettings: document.querySelector("#math-settings"),
  wordSettings: document.querySelector("#word-settings"),
  wordDirection: document.querySelector("#word-direction"),
  wordAnswerMode: document.querySelector("#word-answer-mode"),
  mathCard: document.querySelector("#math-card"),
  wordCard: document.querySelector("#word-card"),
  wordPrompt: document.querySelector("#word-prompt"),
  wordRank: document.querySelector("#word-rank"),
  wordEdit: document.querySelector("#word-edit"),
  wordEditor: document.querySelector("#word-editor"),
  wordEditWord: document.querySelector("#word-edit-word"),
  wordTranslations: document.querySelector("#word-translations"),
  wordEditDirection: document.querySelector("#word-edit-direction"),
  wordEditAnswerMode: document.querySelector("#word-edit-answer-mode"),
  wordEditCoursePosition: document.querySelector("#word-edit-course-position"),
  wordEditMarkdown: document.querySelector("#word-edit-markdown"),
  wordEditorReset: document.querySelector("#word-editor-reset"),
  wordEditorCancel: document.querySelector("#word-editor-cancel"),
  cardManager: document.querySelector("#card-manager"),
  deckReadonlyNote: document.querySelector("#deck-readonly-note"),
  cardForm: document.querySelector("#card-form"),
  cardFormTitle: document.querySelector("#card-form-title"),
  cardEditId: document.querySelector("#card-edit-id"),
  cardWord: document.querySelector("#card-word"),
  cardWordAnalysis: document.querySelector("#card-word-analysis"),
  cardConfirmLemmaRow: document.querySelector("#card-confirm-lemma-row"),
  cardConfirmLemma: document.querySelector("#card-confirm-lemma"),
  cardConfirmLemmaText: document.querySelector("#card-confirm-lemma-text"),
  cardTranslations: document.querySelector("#card-translations"),
  cardDirection: document.querySelector("#card-direction"),
  cardAnswerMode: document.querySelector("#card-answer-mode"),
  cardCoursePosition: document.querySelector("#card-course-position"),
  cardPositionSettings: document.querySelector("#card-position-settings"),
  cardMarkdown: document.querySelector("#card-markdown"),
  cardLinkSelected: document.querySelector("#card-link-selected"),
  cardDependencyStatus: document.querySelector("#card-dependency-status"),
  cardWaitDependencies: document.querySelector("#card-wait-dependencies"),
  cardLinkSearch: document.querySelector("#card-link-search"),
  cardLinkResults: document.querySelector("#card-link-results"),
  cardSave: document.querySelector("#card-save"),
  cardFormCancel: document.querySelector("#card-form-cancel"),
  cardFormMessage: document.querySelector("#card-form-message"),
  cardSearch: document.querySelector("#card-search"),
  cardListCount: document.querySelector("#card-list-count"),
  cardList: document.querySelector("#card-list"),
  cardPagePrev: document.querySelector("#card-page-prev"),
  cardPageNext: document.querySelector("#card-page-next"),
  cardPageStatus: document.querySelector("#card-page-status"),
  petSuggestionsPanel: document.querySelector("#pet-suggestions-panel"),
  petSuggestionsRefresh: document.querySelector("#pet-suggestions-refresh"),
  petSuggestionsStatus: document.querySelector("#pet-suggestions-status"),
  petSuggestionsList: document.querySelector("#pet-suggestions-list"),
  wordInputForm: document.querySelector("#word-input-form"),
  wordInputLabel: document.querySelector("#word-input-label"),
  wordInput: document.querySelector("#word-input"),
  wordDontKnow: document.querySelector("#word-dont-know"),
  wordReveal: document.querySelector("#word-reveal"),
  wordAnswerPanel: document.querySelector("#word-answer-panel"),
  wordAnswer: document.querySelector("#word-answer"),
  wordRelations: document.querySelector("#word-relations"),
  wordRelationLinks: document.querySelector("#word-relation-links"),
  wordGraphBrowser: document.querySelector("#word-graph-browser"),
  wordGraphBack: document.querySelector("#word-graph-back"),
  wordGraphClose: document.querySelector("#word-graph-close"),
  wordGraphWord: document.querySelector("#word-graph-word"),
  wordGraphTranslations: document.querySelector("#word-graph-translations"),
  wordGraphChildren: document.querySelector("#word-graph-children"),
  wordGraphParents: document.querySelector("#word-graph-parents"),
  wordFeedback: document.querySelector("#word-feedback"),
  wordNext: document.querySelector("#word-next"),
  wordGrades: [...document.querySelectorAll("[data-quality]")],
  operations: [...document.querySelectorAll('input[name="operation"]')],
  min: document.querySelector("#range-min"),
  max: document.querySelector("#range-max"),
  problem: document.querySelector("#problem"),
  answer: document.querySelector("#answer"),
  feedback: document.querySelector("#feedback"),
  correct: document.querySelector("#correct-count"),
  streak: document.querySelector("#streak-count"),
  total: document.querySelector("#total-count"),
  reset: document.querySelector("#reset-stats"),
  srsEnabled: document.querySelector("#srs-enabled"),
  srsParameters: document.querySelector("#srs-parameters"),
  srsPTarget: document.querySelector("#srs-p-target"),
  srsLambda: document.querySelector("#srs-lambda"),
  srsLearningRate: document.querySelector("#srs-learning-rate"),
  srsBatchSize: document.querySelector("#srs-batch-size"),
  srsQualityCeiling: document.querySelector("#srs-quality-ceiling"),
  srsK: document.querySelector("#srs-k"),
  srsKValue: document.querySelector("#srs-k-value"),
  srsChart: document.querySelector("#srs-chart"),
  srsIntervals: document.querySelector("#srs-intervals"),
  srsKDeckName: document.querySelector("#srs-k-deck-name"),
  srsTrainK: document.querySelector("#srs-train-k"),
  srsReset: document.querySelector("#srs-reset"),
};

const symbols = { add: "+", subtract: "−", multiply: "×", divide: "÷" };
const defaultMedianMs = { add: 8000, subtract: 8000, multiply: 10000, divide: 10000 };
const MAX_RANGE_VALUE = 1_000_000;
const MAX_BUCKET_SAMPLES = 50;
const SRS_STORAGE_KEY = "math-trainer-srs-v1";
const ACTIVE_DECK_STORAGE_KEY = "trainer-active-deck";
const WORD_DIRECTION_STORAGE_KEY = "trainer-word-direction";
const WORD_ANSWER_MODE_STORAGE_KEY = "trainer-word-answer-mode";
const WORD_OVERRIDES_STORAGE_KEY = "trainer-word-overrides-v1";
const CUSTOM_WORDS_STORAGE_KEY = "trainer-custom-words-v1";
const WORD_LINKS_STORAGE_KEY = "trainer-word-links-v1";
const PREFERENCES_META_STORAGE_KEY = "trainer-preferences-updated-at";
const MATH_SETTINGS_STORAGE_KEY = "trainer-math-settings-v1";
const DECK_NAMES = { math: "Математика", "english-frequency": "Английские слова" };
const WORD_DECK_ID = "english-frequency";
const CARD_LIST_PAGE_SIZE = 50;

function createDeckModel(deckId = "math") {
  const isEnglish = deckId === WORD_DECK_ID;
  return {
    logK: Math.log(SRS.START_K),
    gradSum: 0,
    count: 0,
    curveB: isEnglish ? SRS.curveBForFirstInterval(1, SRS.START_K) : SRS.DEFAULT_B,
    minIntervalMinutes: isEnglish ? 1 : 10,
    _updatedAt: 0,
  };
}

function loadStored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function createDefaultSrsData() {
  return {
    resetAt: 0,
    settings: { ...SRS.DEFAULT_SETTINGS, _updatedAt: 0 },
    deckModels: {
      math: createDeckModel("math"),
      [WORD_DECK_ID]: createDeckModel(WORD_DECK_ID),
    },
    states: {},
    cards: {},
    timing: {},
    timingUpdatedAt: {},
    dependencyQueue: [],
    dependencyQueueUpdatedAt: 0,
    dependencyIntroductions: {},
  };
}

function loadSrsData() {
  const defaults = createDefaultSrsData();
  const saved = loadStored(SRS_STORAGE_KEY, null);
  const oldAdaptive = loadStored("math-trainer-adaptive-v1", null);
  if (!saved) {
    if (oldAdaptive?.buckets) defaults.timing = oldAdaptive.buckets;
    return defaults;
  }

  const data = {
    resetAt: saved.resetAt || 0,
    settings: { ...defaults.settings, ...(saved.settings || {}) },
    deckModels: saved.deckModels || {
      math: { ...createDeckModel("math"), ...(saved.global || {}) },
      [WORD_DECK_ID]: createDeckModel(WORD_DECK_ID),
    },
    states: saved.states || {},
    cards: saved.cards || {},
    timing: saved.timing || oldAdaptive?.buckets || {},
    timingUpdatedAt: saved.timingUpdatedAt || {},
    dependencyQueue: Array.isArray(saved.dependencyQueue) ? saved.dependencyQueue : [],
    dependencyQueueUpdatedAt: Number(saved.dependencyQueueUpdatedAt) || 0,
    dependencyIntroductions: saved.dependencyIntroductions || {},
  };
  const now = Date.now();
  for (const key of Object.keys(data.states)) {
    data.states[key] = SRS.normalizeState(data.states[key], now);
  }
  return data;
}

function getDeckModel(deckId = activeDeckId) {
  srsData.deckModels[deckId] = {
    ...createDeckModel(deckId),
    ...(srsData.deckModels[deckId] || {}),
  };
  return srsData.deckModels[deckId];
}

function getDeckStates(deckId = activeDeckId) {
  const prefix = deckId === WORD_DECK_ID ? "word:" : "";
  return Object.fromEntries(Object.entries(srsData.states).filter(([key]) => (
    prefix ? key.startsWith(prefix) : !key.startsWith("word:")
  )));
}

let stats = loadStored("math-trainer-stats", { correct: 0, streak: 0, total: 0, updatedAt: 0 });
let srsData = loadSrsData();
let activeDeckId = localStorage.getItem(ACTIVE_DECK_STORAGE_KEY) === WORD_DECK_ID ? WORD_DECK_ID : "math";
let wordDirection = ["both", "english-first", "russian-first"].includes(localStorage.getItem(WORD_DIRECTION_STORAGE_KEY))
  ? localStorage.getItem(WORD_DIRECTION_STORAGE_KEY)
  : "both";
let wordAnswerMode = ["russian-input", "always-input", "cards"].includes(localStorage.getItem(WORD_ANSWER_MODE_STORAGE_KEY))
  ? localStorage.getItem(WORD_ANSWER_MODE_STORAGE_KEY)
  : "russian-input";
let preferencesUpdatedAt = Number(localStorage.getItem(PREFERENCES_META_STORAGE_KEY)) || 0;
let wordOverrides = loadStored(WORD_OVERRIDES_STORAGE_KEY, {});
let customWords = loadStored(CUSTOM_WORDS_STORAGE_KEY, {});
let wordLinks = loadStored(WORD_LINKS_STORAGE_KEY, {});
let canEditSharedDeck = localStorage.getItem("trainer-can-edit-deck") === "1";
let builtInWordLinks = {};
let mathPreferences = loadStored(MATH_SETTINGS_STORAGE_KEY, {
  min: 1,
  max: 10,
  operations: ["add", "subtract", "multiply", "divide"],
  updatedAt: 0,
});
let wordDeck = null;
const builtInWordCardIndex = new Map();
let wordFrequencyRanks = new Map();
let knownWordLemmas = new Set();
let wordFormLemmas = new Map();
let wordFrequencyIndexReady = false;
let currentWord = null;
let currentWordDirection = "english-first";
let pendingWordQuality = null;
let pendingWordCorrect = false;
let current = null;
let answered = false;
let nextProblemTimer = null;
let wordResultScrollTimer = null;
let problemStartedAt = 0;
let pausedAt = null;
let pausedDuration = 0;
let cardListPage = 0;
let editingChildIds = [];
let editingAutoChildIds = [];
let editingMissingDependencies = [];
let pendingCardInsertPosition = null;
let dependencyUpdateTimer = null;
let inlineCardFormHome = null;
let inlineCardEditId = null;
let inlineCardInsertPosition = null;
let graphBrowseId = null;
let graphHistory = [];
let lastAnalyzedCardWord = "";

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const digitCount = (value) => String(Math.abs(value)).length;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

function formatInterval(milliseconds) {
  const minutes = Math.max(1, milliseconds / 60000);
  if (minutes < 60) return `${Math.round(minutes)} мин`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)} ч`;
  const days = hours / 24;
  if (days < 60) return `${Math.round(days)} дн`;
  if (days < 730) return `${Math.round(days / 30)} мес`;
  return `${(days / 365).toFixed(days < 3650 ? 1 : 0)} г`;
}

function normalizeWordAnswer(value) {
  return String(value)
    .trim()
    .toLocaleLowerCase()
    .replace(/ё/g, "е")
    .replace(/[’`]/g, "'")
    .replace(/\s*(?:->|→)\s*/g, " → ")
    .replace(/\s+/g, " ");
}

function formatCardArrows(value) {
  return String(value).trim().replace(/\s*->\s*/g, " → ").replace(/\s+/g, " ");
}

function editDistance(left, right) {
  const a = [...left];
  const b = [...right];
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length];
}

function wordLengthBucket(length) {
  if (length <= 4) return "1-4";
  if (length <= 7) return "5-7";
  if (length <= 11) return "8-11";
  return "12+";
}

function getRange() {
  const rawMin = Number.parseInt(els.min.value, 10) || 1;
  const rawMax = Number.parseInt(els.max.value, 10) || 10;
  const min = Math.min(MAX_RANGE_VALUE, Math.max(1, Math.min(rawMin, rawMax)));
  const max = Math.min(MAX_RANGE_VALUE, Math.max(rawMin, rawMax, min + 1));
  els.min.value = min;
  els.max.value = max;
  return { min, max };
}

function getOperations() {
  const selected = els.operations.filter((item) => item.checked).map((item) => item.value);
  if (selected.length) return selected;
  els.operations[0].checked = true;
  return ["add"];
}

function applyMathPreferences() {
  els.min.value = mathPreferences.min;
  els.max.value = mathPreferences.max;
  els.operations.forEach((item) => {
    item.checked = mathPreferences.operations.includes(item.value);
  });
}

function saveMathPreferencesFromUi() {
  const range = getRange();
  mathPreferences = {
    min: range.min,
    max: range.max,
    operations: getOperations(),
    updatedAt: Date.now(),
  };
  localStorage.setItem(MATH_SETTINGS_STORAGE_KEY, JSON.stringify(mathPreferences));
  notifyLocalDataChanged();
}

function problemKey(problem) {
  let { left, right } = problem;
  if ((problem.operation === "add" || problem.operation === "multiply") && left > right) {
    [left, right] = [right, left];
  }
  return `${problem.operation}:${left}:${right}`;
}

function bucketKey(problem) {
  const digits = Math.max(digitCount(problem.left), digitCount(problem.right));
  return `${problem.operation}:${digits}`;
}

function problemFitsRange(problem, range) {
  if (problem.operation === "divide") {
    return problem.right >= range.min && problem.right <= range.max
      && problem.result >= range.min && problem.result <= range.max;
  }
  return problem.left >= range.min && problem.left <= range.max
    && problem.right >= range.min && problem.right <= range.max;
}

function getDueProblem(range, operations) {
  if (!srsData.settings.enabled) return null;
  const now = Date.now();
  const due = Object.entries(srsData.states)
    .filter(([key, state]) => state.due <= now && key !== current?.key)
    .map(([key, state]) => ({ key, state, card: srsData.cards[key] }))
    .filter((item) => item.card)
    .filter((item) => operations.includes(item.card.operation))
    .filter((item) => problemFitsRange(item.card, range))
    .sort((a, b) => a.state.due - b.state.due);
  return due[0]?.card || null;
}

function generateProblem(range, operations) {
  const operation = operations[randomInt(0, operations.length - 1)];
  let left;
  let right;
  let result;

  if (operation === "divide") {
    right = randomInt(Math.max(2, range.min), range.max);
    result = randomInt(range.min, range.max);
    left = right * result;
  } else {
    left = randomInt(range.min, range.max);
    right = randomInt(range.min, range.max);
    if (operation === "subtract") {
      [left, right] = [Math.max(left, right), Math.min(left, right)];
      result = left - right;
    } else {
      result = operation === "add" ? left + right : left * right;
    }
  }

  return { left, right, operation, result };
}

function generateAvailableProblem(range, operations) {
  let candidate = generateProblem(range, operations);
  if (!srsData.settings.enabled) return candidate;
  const now = Date.now();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const key = problemKey(candidate);
    const state = srsData.states[key];
    if (key !== current?.key && (!state || state.due <= now)) return candidate;
    candidate = generateProblem(range, operations);
  }
  return candidate;
}

function startProblemTimer() {
  problemStartedAt = performance.now();
  pausedAt = document.hidden ? problemStartedAt : null;
  pausedDuration = 0;
}

function getResponseTime() {
  const now = performance.now();
  const currentPause = pausedAt === null ? 0 : now - pausedAt;
  return Math.max(0, now - problemStartedAt - pausedDuration - currentPause);
}

function createMathProblem() {
  window.clearTimeout(nextProblemTimer);
  nextProblemTimer = null;
  const range = getRange();
  const operations = getOperations();
  const due = getDueProblem(range, operations);
  current = due ? { ...due } : generateAvailableProblem(range, operations);
  current.key = problemKey(current);

  answered = false;
  els.problem.textContent = `${current.left} ${symbols[current.operation]} ${current.right}`;
  els.answer.value = "";
  els.answer.disabled = false;
  els.feedback.textContent = "\u00a0";
  els.feedback.className = "feedback";
  startProblemTimer();
  els.answer.focus();
}

function wordStateKey(card) {
  return `word:${card.id}`;
}

function effectiveWord(card) {
  const override = wordOverrides[card?.id];
  return override?.word?.trim() || card?.word || "";
}

function effectiveTranslations(card) {
  const override = wordOverrides[card?.id];
  return override?.translations?.length ? override.translations : (card?.translations || []);
}

function usesMarkdown(card) {
  const override = wordOverrides[card?.id];
  if (typeof override?.markdown === "boolean") return override.markdown;
  return card?.markdown === true;
}

const CARD_DIRECTIONS = ["both", "english-first", "russian-first"];
const CARD_ANSWER_MODES = ["russian-input", "always-input", "cards"];

function cardSettingOverride(card, key, allowed) {
  const value = wordOverrides[card?.id]?.[key] ?? card?.[key];
  return allowed.includes(value) ? value : "inherit";
}

function effectiveCardDirection(card) {
  const value = cardSettingOverride(card, "directionOverride", CARD_DIRECTIONS);
  return value === "inherit" ? wordDirection : value;
}

function effectiveCardAnswerMode(card) {
  const value = cardSettingOverride(card, "answerModeOverride", CARD_ANSWER_MODES);
  return value === "inherit" ? wordAnswerMode : value;
}

function chooseCardDirection(card) {
  const direction = effectiveCardDirection(card);
  return direction === "both"
    ? (Math.random() < 0.5 ? "english-first" : "russian-first")
    : direction;
}

function followsWithDependencies(card) {
  const override = wordOverrides[card?.id];
  if (typeof override?.followWithDependencies === "boolean") return override.followWithDependencies;
  if (typeof override?.waitForDependencies === "boolean") return override.waitForDependencies && !card?.irregularForms;
  if (typeof card?.followWithDependencies === "boolean") return card.followWithDependencies;
  return card?.waitForDependencies === true && !card?.irregularForms;
}

function unresolvedDependencies(card) {
  const override = wordOverrides[card?.id];
  if (Array.isArray(override?.unresolvedDependencies)) return override.unresolvedDependencies;
  return Array.isArray(card?.unresolvedDependencies) ? card.unresolvedDependencies : [];
}

function parseTranslations(value) {
  return [...new Set(String(value).split(/\r?\n/).map((item) => item.trim()).filter(Boolean))];
}

function parseCardBack(value, markdown) {
  const text = String(value).trim();
  return markdown ? (text ? [text] : []) : parseTranslations(text);
}

function activeCustomWords() {
  return Object.values(customWords)
    .filter((card) => card && !card.deleted && card.word && card.translations?.length)
    .sort((left, right) => (left.createdAt || 0) - (right.createdAt || 0));
}

function frequencyRankForWord(word) {
  return wordFrequencyRanks.get(normalizeWordAnswer(word)) || null;
}

function isSingleEnglishWord(word) {
  return englishTokens(word).length === 1 && normalizeWordAnswer(word) === englishTokens(word)[0];
}

function customCardDeckPosition(card) {
  if (!isSingleEnglishWord(effectiveWord(card))) return Number.POSITIVE_INFINITY;
  const frequencyRank = Number(card.frequencyRank) || frequencyRankForWord(effectiveWord(card));
  if (!frequencyRank || !wordDeck) return Number.POSITIVE_INFINITY;
  let position = 0;
  wordDeck.words.forEach((builtIn) => {
    if (builtIn.subcardOnly) return;
    const builtInFrequencyRank = frequencyRankForWord(effectiveWord(builtIn));
    if (builtInFrequencyRank && builtInFrequencyRank <= frequencyRank) position += 1;
  });
  return position + 0.5;
}

function parseCoursePosition(value) {
  const position = Number(value);
  return Number.isInteger(position) && position >= 1 ? position : null;
}

function coursePositionOverride(card) {
  return parseCoursePosition(wordOverrides[card?.id]?.coursePosition ?? card?.coursePosition);
}

function cardDeckPosition(card) {
  if (card.custom) return customCardDeckPosition(card);
  return Number(card.rank) || Number.POSITIVE_INFINITY;
}

function compareAutomaticCardOrder(left, right) {
    const positionDifference = cardDeckPosition(left) - cardDeckPosition(right);
    if (Number.isFinite(positionDifference) && positionDifference !== 0) return positionDifference;
    if (left.custom !== right.custom) return left.custom ? 1 : -1;
    if (left.subcardOnly !== right.subcardOnly) return left.subcardOnly ? 1 : -1;
    return (left.createdAt || left.rank || 0) - (right.createdAt || right.rank || 0);
}

function orderWordCards(cards) {
  const automatic = cards
    .filter((card) => coursePositionOverride(card) === null)
    .sort(compareAutomaticCardOrder);
  const manual = cards
    .filter((card) => coursePositionOverride(card) !== null)
    .sort((left, right) => {
      const positionDifference = coursePositionOverride(left) - coursePositionOverride(right);
      if (positionDifference !== 0) return positionDifference;
      return (left.createdAt || left.rank || 0) - (right.createdAt || right.rank || 0);
    });

  let previousPosition = null;
  let samePositionOffset = 0;
  manual.forEach((card) => {
    const position = coursePositionOverride(card);
    if (position === previousPosition) samePositionOffset += 1;
    else {
      previousPosition = position;
      samePositionOffset = 0;
    }
    const insertionIndex = Math.min(position - 1 + samePositionOffset, automatic.length);
    automatic.splice(insertionIndex, 0, card);
  });
  return automatic;
}

function rawWordCards() {
  return [...(wordDeck?.words || []), ...activeCustomWords()];
}

function allWordCards() {
  return orderWordCards(rawWordCards());
}

function trainableWordCards() {
  return orderWordCards(rawWordCards().filter((card) => !card.subcardOnly || card.irregularForms));
}

function findWordCard(cardId) {
  const custom = customWords[cardId];
  if (custom && !custom.deleted && custom.word && custom.translations?.length) return custom;
  const cached = builtInWordCardIndex.get(cardId);
  if (cached) return cached;
  const builtIn = wordDeck?.words?.find((card) => card.id === cardId) || null;
  if (builtIn) builtInWordCardIndex.set(cardId, builtIn);
  return builtIn;
}

function customChildIdsFor(cardId) {
  const record = wordLinks[cardId];
  if (!record || record.deleted || !Array.isArray(record.childIds)) return [];
  return [...new Set(record.childIds)].filter((id) => id !== cardId && findWordCard(id));
}

function storedAutomaticChildIdsFor(cardId) {
  const record = wordLinks[cardId];
  if (!record || record.deleted || !Array.isArray(record.automaticChildIds)) return null;
  return [...new Set(record.automaticChildIds)].filter((id) => id !== cardId && findWordCard(id));
}

function childIdsFor(cardId) {
  const customIds = customChildIdsFor(cardId);
  const builtInIds = builtInWordLinks[cardId] || [];
  return [...new Set([...builtInIds, ...customIds])].filter((id) => id !== cardId && findWordCard(id));
}

function childCardsFor(cardId) {
  return childIdsFor(cardId).map(findWordCard).filter(Boolean);
}

function parentCardsFor(cardId) {
  const parentIds = new Set([
    ...Object.entries(builtInWordLinks)
      .filter(([, childIds]) => childIds.includes(cardId))
      .map(([parentId]) => parentId),
    ...Object.entries(wordLinks)
      .filter(([, record]) => !record?.deleted && record?.childIds?.includes(cardId))
      .map(([parentId]) => parentId),
  ]);
  return [...parentIds]
    .filter((parentId) => parentId !== cardId)
    .map((parentId) => findWordCard(parentId))
    .filter(Boolean);
}

function installIrregularVerbs(deck, irregularData) {
  const verbs = Array.isArray(irregularData?.verbs) ? irregularData.verbs : [];
  const byWord = new Map(deck.words.map((card) => [normalizeWordAnswer(card.word), card]));
  const nextRank = () => deck.words.filter((card) => !card.subcardOnly).length + 1;
  builtInWordLinks = {};

  verbs.forEach((verb) => {
    const base = String(verb.base || "").trim();
    const past = String(verb.past || "").trim();
    const participle = String(verb.participle || "").trim();
    if (!base || !past || !participle) return;
    const key = normalizeWordAnswer(base);
    let parent = byWord.get(key);
    if (!parent) {
      parent = {
        id: `irr-base-${key.replace(/[^a-z0-9]+/g, "-")}`,
        rank: nextRank(),
        word: base,
        translations: [verb.translation || "неправильный глагол"],
        translationProbabilities: [null],
        frequency: 0,
        pos: ["v"],
        d: 1,
        irregularAdded: true,
      };
      deck.words.push(parent);
      byWord.set(key, parent);
    }
    parent.followWithDependencies = true;

    const formsId = `irr-forms-${key.replace(/[^a-z0-9]+/g, "-")}`;
    const present = String(verb.present || "").trim();
    const infinitiveForms = present ? `${base}/${present}` : base;
    deck.words.push({
      id: formsId,
      rank: parent.rank,
      word: `${infinitiveForms} → ${past} → ${participle}`,
      translations: [verb.translation || effectiveTranslations(parent)[0] || "формы неправильного глагола"],
      translationProbabilities: [null],
      frequency: parent.frequency || 0,
      pos: ["v"],
      d: 1,
      subcardOnly: true,
      irregularForms: true,
    });
    builtInWordLinks[parent.id] = [...new Set([...(builtInWordLinks[parent.id] || []), formsId])];
  });
}

function saveWordLinks() {
  localStorage.setItem(WORD_LINKS_STORAGE_KEY, JSON.stringify(wordLinks));
  notifyLocalDataChanged();
}

function createRelationButton(card, onClick, removable = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `relation-chip${removable ? " removable" : ""}`;
  const translation = effectiveTranslations(card)[0];
  button.textContent = `${effectiveWord(card)}${translation ? ` · ${translation}` : ""}${removable ? " ×" : ""}`;
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  button.addEventListener("click", onClick);
  return button;
}

function closeGraphBrowser() {
  graphBrowseId = null;
  graphHistory = [];
  els.wordGraphBrowser.hidden = true;
}

function renderGraphGroup(container, title, cards) {
  container.replaceChildren();
  if (!cards.length) return;
  const heading = document.createElement("h4");
  heading.textContent = title;
  const links = document.createElement("div");
  links.className = "relation-links";
  cards.forEach((card) => {
    links.append(createRelationButton(card, () => openGraphCard(card.id)));
  });
  container.append(heading, links);
}

function renderGraphBrowser() {
  const card = findWordCard(graphBrowseId);
  if (!card) {
    closeGraphBrowser();
    return;
  }
  els.wordGraphBrowser.hidden = false;
  els.wordGraphWord.textContent = effectiveWord(card);
  if (usesMarkdown(card)) renderMarkdown(els.wordGraphTranslations, effectiveTranslations(card).join("\n"));
  else renderPlainText(els.wordGraphTranslations, effectiveTranslations(card).join(" · "));
  renderGraphGroup(els.wordGraphChildren, "Связанные карточки", childCardsFor(card.id));
  renderGraphGroup(els.wordGraphParents, "Связана с карточками", parentCardsFor(card.id));
  els.wordGraphBack.disabled = graphHistory.length === 0;
}

function openGraphCard(cardId) {
  if (!findWordCard(cardId)) return;
  window.clearTimeout(nextProblemTimer);
  nextProblemTimer = null;
  const previous = graphBrowseId || currentWord?.id;
  if (previous && previous !== cardId) graphHistory.push(previous);
  graphBrowseId = cardId;
  renderGraphBrowser();
}

function renderCurrentWordRelations() {
  const children = currentWord ? childCardsFor(currentWord.id) : [];
  els.wordRelationLinks.replaceChildren();
  children.forEach((card) => {
    els.wordRelationLinks.append(createRelationButton(card, () => openGraphCard(card.id)));
  });
  els.wordRelations.hidden = children.length === 0;
}

function appendMarkdownInline(parent, value) {
  const text = String(value);
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_)/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) parent.append(document.createTextNode(text.slice(cursor, match.index)));
    const token = match[0];
    let element;
    if (token.startsWith("`")) element = document.createElement("code");
    else if (token.startsWith("**") || token.startsWith("__")) element = document.createElement("strong");
    else element = document.createElement("em");
    const edge = token.startsWith("**") || token.startsWith("__") ? 2 : 1;
    element.textContent = token.slice(edge, -edge);
    parent.append(element);
    cursor = match.index + token.length;
  }
  if (cursor < text.length) parent.append(document.createTextNode(text.slice(cursor)));
}

function isMarkdownBlockStart(line) {
  return /^\s*(?:```|#{1,3}\s+|[-*_]{3,}\s*$|>\s?|[-+*]\s+|\d+\.\s+)/.test(line);
}

function renderMarkdown(target, value) {
  target.replaceChildren();
  target.classList.add("markdown-content");
  const lines = String(value).replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (/^\s*```/.test(line)) {
      index += 1;
      const codeLines = [];
      while (index < lines.length && !/^\s*```/.test(lines[index])) codeLines.push(lines[index++]);
      if (index < lines.length) index += 1;
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeLines.join("\n");
      pre.append(code);
      target.append(pre);
      continue;
    }
    const heading = line.match(/^\s*(#{1,3})\s+(.+)$/);
    if (heading) {
      const element = document.createElement(`h${heading[1].length + 1}`);
      appendMarkdownInline(element, heading[2]);
      target.append(element);
      index += 1;
      continue;
    }
    if (/^\s*[-*_]{3,}\s*$/.test(line)) {
      target.append(document.createElement("hr"));
      index += 1;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = document.createElement("blockquote");
      const parts = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) parts.push(lines[index++].replace(/^\s*>\s?/, ""));
      appendMarkdownInline(quote, parts.join(" "));
      target.append(quote);
      continue;
    }
    const unordered = /^\s*[-+*]\s+/.test(line);
    const ordered = /^\s*\d+\.\s+/.test(line);
    if (unordered || ordered) {
      const list = document.createElement(ordered ? "ol" : "ul");
      const itemPattern = ordered ? /^\s*\d+\.\s+(.+)$/ : /^\s*[-+*]\s+(.+)$/;
      while (index < lines.length) {
        const itemMatch = lines[index].match(itemPattern);
        if (!itemMatch) break;
        const item = document.createElement("li");
        appendMarkdownInline(item, itemMatch[1]);
        list.append(item);
        index += 1;
      }
      target.append(list);
      continue;
    }
    const paragraphLines = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !isMarkdownBlockStart(lines[index])) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    const paragraph = document.createElement("p");
    appendMarkdownInline(paragraph, paragraphLines.join(" "));
    target.append(paragraph);
  }
}

function renderPlainText(target, value) {
  target.classList.remove("markdown-content");
  target.textContent = value;
}

function renderCurrentWordText() {
  if (!currentWord) return;
  const translations = effectiveTranslations(currentWord);
  const isEnglishFirst = currentWordDirection === "english-first";
  const word = effectiveWord(currentWord);
  const markdown = usesMarkdown(currentWord);
  const separator = markdown || effectiveCardAnswerMode(currentWord) === "cards" ? "\n" : " · ";
  const back = translations.join(separator);
  if (isEnglishFirst) {
    renderPlainText(els.wordPrompt, word);
    if (markdown) renderMarkdown(els.wordAnswer, back);
    else renderPlainText(els.wordAnswer, back);
  } else {
    if (markdown) renderMarkdown(els.wordPrompt, back);
    else renderPlainText(els.wordPrompt, translations[0]);
    renderPlainText(els.wordAnswer, word);
  }
}

function saveWordOverrides() {
  localStorage.setItem(WORD_OVERRIDES_STORAGE_KEY, JSON.stringify(wordOverrides));
  notifyLocalDataChanged();
}

function saveCustomWords() {
  localStorage.setItem(CUSTOM_WORDS_STORAGE_KEY, JSON.stringify(customWords));
  notifyLocalDataChanged();
}

function enqueueNewDependencies(card) {
  if (!card || !followsWithDependencies(card)) return;
  const childIds = childIdsFor(card.id);
  if (!childIds.length) return;
  const previous = srsData.dependencyIntroductions?.[card.id];
  const introducedIds = new Set(previous?.childIds || []);
  const newChildIds = childIds.filter((id) => !introducedIds.has(id));
  if (!newChildIds.length) return;

  const trainableIds = new Set(trainableWordCards().map((candidate) => candidate.id));
  const queuedIds = newChildIds.filter((id) => (
    trainableIds.has(id) && !srsData.states[wordStateKey(findWordCard(id))]
  ));
  const existingQueue = (srsData.dependencyQueue || []).filter((id) => !queuedIds.includes(id));
  const now = Date.now();
  srsData.dependencyQueue = [...queuedIds, ...existingQueue];
  srsData.dependencyQueueUpdatedAt = now;
  srsData.dependencyIntroductions = {
    ...(srsData.dependencyIntroductions || {}),
    [card.id]: { childIds: [...new Set([...introducedIds, ...childIds])], updatedAt: now },
  };
  saveSrsData();
}

function nextQueuedDependency(cards) {
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const previousQueue = Array.isArray(srsData.dependencyQueue) ? srsData.dependencyQueue : [];
  const queue = [...new Set(previousQueue)].filter((id) => {
    const card = cardsById.get(id);
    return card && !srsData.states[wordStateKey(card)];
  });
  if (queue.length !== previousQueue.length || queue.some((id, index) => id !== previousQueue[index])) {
    srsData.dependencyQueue = queue;
    srsData.dependencyQueueUpdatedAt = Date.now();
    saveSrsData();
  }
  return cardsById.get(queue[0]) || null;
}

function pickWordCard() {
  const cards = trainableWordCards();
  if (!cards.length) return null;
  const queuedDependency = nextQueuedDependency(cards);
  if (queuedDependency) return queuedDependency;
  const now = Date.now();
  const due = cards
    .map((card) => ({ card, state: srsData.states[wordStateKey(card)] }))
    .filter((item) => item.state?.due <= now && item.card.id !== currentWord?.id)
    .sort((a, b) => a.state.due - b.state.due);
  if (due.length) return due[0].card;
  const nextNew = cards.find((card) => !srsData.states[wordStateKey(card)] && card.id !== currentWord?.id);
  if (nextNew) return nextNew;
  return cards
    .filter((card) => card.id !== currentWord?.id)
    .sort((a, b) => srsData.states[wordStateKey(a)].due - srsData.states[wordStateKey(b)].due)[0]
    || currentWord;
}

function shouldTypeWordAnswer() {
  const answerMode = effectiveCardAnswerMode(currentWord);
  if (answerMode === "cards" || usesMarkdown(currentWord)) return false;
  return answerMode === "always-input" || currentWordDirection === "russian-first";
}

function normalizeTypedWordAnswer(value) {
  if (currentWord?.irregularForms && currentWordDirection === "russian-first") {
    return (normalizeWordAnswer(value).match(/[a-z]+(?:'[a-z]+)?/g) || []).join(" ");
  }
  return normalizeWordAnswer(value);
}

function updateWordInputLabel() {
  els.wordInputLabel.textContent = currentWord?.irregularForms && currentWordDirection === "russian-first"
    ? "Напиши формы глагола по порядку"
    : (currentWordDirection === "russian-first" ? "Напиши английское слово" : "Напиши перевод");
}

function expectedWordAnswers() {
  if (!currentWord) return [];
  const answers = currentWordDirection === "russian-first"
    ? [effectiveWord(currentWord)]
    : effectiveTranslations(currentWord);
  return [...new Set(answers.map(normalizeTypedWordAnswer).filter(Boolean))];
}

function wordTimingKey(answerLength) {
  const direction = currentWordDirection === "russian-first" ? "english" : "russian";
  return `word-input:${direction}:${wordLengthBucket(answerLength)}`;
}

function automaticWordQuality(responseTime, answerLength) {
  const key = wordTimingKey(answerLength);
  const samples = srsData.timing[key] || [];
  const baseline = samples.length >= 10 ? median(samples) : 1200 + answerLength * 450;
  let quality = 0.75;
  if (responseTime <= baseline * 0.75) quality = 1;
  else if (responseTime > baseline * 1.5) quality = 0.5;
  srsData.timing[key] = [...samples, Math.round(responseTime)].slice(-MAX_BUCKET_SAMPLES);
  srsData.timingUpdatedAt[key] = Date.now();
  saveSrsData();
  return quality;
}

function qualityLabel(quality) {
  if (quality <= 0) return "Не помню";
  if (quality <= 0.5) return "Трудно";
  if (quality < 1) return "Помню";
  return "Легко";
}

function selectPendingWordQuality(quality, correct = quality > 0) {
  pendingWordQuality = quality;
  pendingWordCorrect = correct;
  els.wordGrades.forEach((button) => {
    button.classList.toggle("selected", Number(button.dataset.quality) === quality);
  });
}

function showTypedWordResult(quality, correct, message) {
  if (answered) return;
  answered = true;
  selectPendingWordQuality(quality, correct);
  els.wordInput.blur();
  els.wordInput.disabled = true;
  els.wordDontKnow.disabled = true;
  els.wordInputForm.hidden = true;
  els.wordAnswerPanel.hidden = false;
  els.wordNext.hidden = false;
  els.wordFeedback.textContent = `${message} Оценка: ${qualityLabel(quality)}. Её можно изменить.`;
  els.wordFeedback.classList.add(correct ? "correct" : "incorrect");
  wordResultScrollTimer = window.setTimeout(() => {
    wordResultScrollTimer = null;
    if (typeof els.wordAnswerPanel.scrollIntoView !== "function") return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    els.wordAnswerPanel.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "center",
    });
  }, 80);
}

function commitPendingWordGrade() {
  if (pendingWordQuality === null || !currentWord) return;
  updateWordSrs(pendingWordQuality);
  enqueueNewDependencies(currentWord);
  stats.total += 1;
  if (pendingWordCorrect) {
    stats.correct += 1;
    stats.streak += 1;
  } else {
    stats.streak = 0;
  }
  stats.updatedAt = Date.now();
  pendingWordQuality = null;
  pendingWordCorrect = false;
  renderStats();
}

function setCardFormMessage(message = "", error = false) {
  els.cardFormMessage.textContent = message;
  els.cardFormMessage.className = `account-message${error ? " error" : ""}`;
}

function ensureCardFormHome() {
  if (inlineCardFormHome || !els.cardForm?.parentNode) return;
  inlineCardFormHome = document.createComment("card-form-home");
  els.cardForm.parentNode.insertBefore(inlineCardFormHome, els.cardForm);
}

function restoreCardFormLocation() {
  ensureCardFormHome();
  if (inlineCardFormHome?.parentNode) {
    inlineCardFormHome.parentNode.insertBefore(els.cardForm, inlineCardFormHome.nextSibling);
  }
  els.cardForm.classList.remove("card-form-inline");
}

function resetCardForm() {
  restoreCardFormLocation();
  inlineCardEditId = null;
  inlineCardInsertPosition = null;
  els.cardForm.reset();
  pendingCardInsertPosition = null;
  els.cardEditId.value = "";
  editingChildIds = [];
  editingAutoChildIds = [];
  editingMissingDependencies = [];
  els.cardWaitDependencies.checked = true;
  els.cardPositionSettings.open = false;
  els.cardDirection.value = "inherit";
  els.cardAnswerMode.value = "inherit";
  els.cardFormTitle.textContent = "Добавить карточку";
  els.cardSave.textContent = "Добавить";
  els.cardFormCancel.hidden = true;
  lastAnalyzedCardWord = "";
  setCardFormMessage();
  renderLinkEditor();
  updateAutomaticDependencies();
  updateCardWordAnalysis();
}

function englishTokens(value) {
  return [...new Set((normalizeWordAnswer(value).match(/[a-z]+(?:'[a-z]+)?/g) || []))];
}

function analyzeCardWord(value, editingId = "") {
  const normalized = normalizeWordAnswer(value);
  const tokens = englishTokens(value);
  if (!normalized || tokens.length !== 1 || normalized !== tokens[0]) {
    return { kind: normalized ? "phrase" : "empty", entered: normalized };
  }
  const entered = tokens[0];
  const mappedLemma = wordFormLemmas.get(entered);
  const isKnownLemma = knownWordLemmas.has(entered);
  const lemma = mappedLemma || entered;
  const existing = rawWordCards().find((card) => (
    card.id !== editingId
      && !card.subcardOnly
      && normalizeWordAnswer(effectiveWord(card)) === lemma
  )) || null;
  return {
    kind: mappedLemma ? "form" : (isKnownLemma ? "lemma" : "unknown"),
    entered,
    lemma,
    existing,
    frequencyRank: frequencyRankForWord(lemma) || frequencyRankForWord(entered),
    needsConfirmation: !isKnownLemma && !mappedLemma,
  };
}

function formatFrequencyRank(rank) {
  return rank ? `примерно № ${rank.toLocaleString("ru-RU")} в wordfreq` : "частота в первых 100 000 словах не найдена";
}

function updateCardWordAnalysis() {
  if (!els.cardWordAnalysis) return;
  const normalized = normalizeWordAnswer(els.cardWord.value);
  if (normalized !== lastAnalyzedCardWord) {
    els.cardConfirmLemma.checked = false;
    lastAnalyzedCardWord = normalized;
  }
  els.cardConfirmLemmaRow.hidden = true;
  els.cardConfirmLemmaText.textContent = "Считать введённое слово основной формой";
  if (!normalized) {
    els.cardWordAnalysis.textContent = "Для одиночного слова будет проверена основная форма и частотность.";
    return;
  }
  if (els.cardEditId.value) {
    els.cardWordAnalysis.textContent = "При редактировании написание сохраняется без автоматической замены.";
    return;
  }
  const analysis = analyzeCardWord(els.cardWord.value);
  if (analysis.kind === "phrase") {
    els.cardWordAnalysis.textContent = "Для фразы будут найдены связанные слова. Её место задаётся вручную позицией курса.";
    return;
  }
  if (!wordFrequencyIndexReady) {
    els.cardWordAnalysis.textContent = "Индекс основных форм и частотности загружается…";
    return;
  }
  if (analysis.kind === "form") {
    els.cardWordAnalysis.textContent = analysis.existing
      ? `«${analysis.entered}» — форма «${analysis.lemma}»; такая карточка уже есть.`
      : `«${analysis.entered}» будет добавлено как «${analysis.lemma}» · ${formatFrequencyRank(analysis.frequencyRank)}.`;
    return;
  }
  if (analysis.kind === "lemma") {
    els.cardWordAnalysis.textContent = analysis.existing
      ? `Основная форма «${analysis.lemma}» уже есть в колоде.`
      : `Основная форма найдена · ${formatFrequencyRank(analysis.frequencyRank)}.`;
    return;
  }
  els.cardConfirmLemmaRow.hidden = false;
  els.cardConfirmLemmaText.textContent = `Считать «${analysis.entered}» основной формой`;
  els.cardWordAnalysis.textContent = `${formatFrequencyRank(analysis.frequencyRank)}. Основная форма не найдена — подтвердите слово вручную.`;
}

function cardEnglishTokens(card) {
  return englishTokens(effectiveWord(card));
}

function createAutomaticDependencyLookup(editingId = "") {
  const exact = new Map();
  const forms = new Map();
  rawWordCards().forEach((card) => {
    if (card.id === editingId) return;
    const word = normalizeWordAnswer(effectiveWord(card));
    if (word && !exact.has(word)) exact.set(word, card);
    if (!card.subcardOnly) return;
    cardEnglishTokens(card).forEach((token) => {
      if (!forms.has(token)) forms.set(token, card);
    });
  });
  return { exact, forms };
}

function findAutomaticDependency(token, editingId = "", lookup = null) {
  const index = lookup || createAutomaticDependencyLookup(editingId);
  const lemma = wordFormLemmas.get(token);
  return (lemma && index.exact.get(lemma))
    || index.exact.get(token)
    || index.forms.get(token)
    || null;
}

function dependencyTokensForCard(front, back) {
  const frontTokens = englishTokens(front);
  const backTokens = englishTokens(back);
  const normalizedFront = normalizeWordAnswer(front);
  const isSingleWordCard = frontTokens.length === 1 && normalizedFront === frontTokens[0];
  return [...new Set([...frontTokens, ...backTokens])].filter((token) => (
    !isSingleWordCard || token !== frontTokens[0]
  ));
}

function automaticDependencyIds(front, back, editingId = "") {
  const lookup = createAutomaticDependencyLookup(editingId);
  return [...new Set(dependencyTokensForCard(front, back)
    .map((token) => findAutomaticDependency(token, editingId, lookup)?.id)
    .filter(Boolean))];
}

async function addTranslatedDependencyCard(token, button) {
  if (!canEditSharedDeck || button.disabled) return;
  const existing = findAutomaticDependency(token, els.cardEditId.value);
  if (existing) {
    updateAutomaticDependencies();
    return;
  }
  const analysis = analyzeCardWord(token);
  const word = analysis.lemma || token;
  button.disabled = true;
  button.textContent = `${token}: переводим…`;
  try {
    const response = await fetch(`/api/translate?word=${encodeURIComponent(word)}`, {
      credentials: "same-origin",
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || `HTTP ${response.status}`);
    const translations = [...new Set((value.translations || [])
      .map((translation) => String(translation).trim())
      .filter(Boolean))].slice(0, 3);
    if (!translations.length) throw new Error("Перевод не найден");

    if (analysis.existing) {
      updateAutomaticDependencies();
      return;
    }
    const now = Date.now();
    const id = typeof crypto.randomUUID === "function"
      ? `custom-${crypto.randomUUID()}`
      : `custom-${now}-${Math.random().toString(36).slice(2)}`;
    customWords[id] = {
      id,
      word,
      translations,
      d: 1,
      custom: true,
      frequencyRank: analysis.frequencyRank || frequencyRankForWord(word),
      lemmaConfirmed: true,
      followWithDependencies: false,
      directionOverride: "inherit",
      answerModeOverride: "inherit",
      coursePosition: null,
      markdown: false,
      unresolvedDependencies: [],
      createdAt: now,
      updatedAt: now,
    };
    saveCustomWords();
    resolveWaitingCustomCards();
    updateAutomaticDependencies();
    renderCardList();
    setCardFormMessage(`Карточка «${word}» добавлена: ${translations.join(" · ")}.`);
  } catch (error) {
    button.disabled = false;
    button.textContent = `+ ${token}`;
    setCardFormMessage(`Не удалось перевести «${token}»: ${error.message}`, true);
  }
}

function renderMissingDependencyButtons(tokens) {
  els.cardDependencyStatus.replaceChildren();
  els.cardDependencyStatus.append("Не найдены: ");
  tokens.forEach((token) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "missing-dependency-button";
    button.textContent = `+ ${token}`;
    button.disabled = !canEditSharedDeck;
    button.title = canEditSharedDeck
      ? `Перевести и добавить карточку «${token}»`
      : "Изменять общую колоду может только администратор";
    button.addEventListener("click", () => addTranslatedDependencyCard(token, button));
    els.cardDependencyStatus.append(button);
  });
  els.cardDependencyStatus.append(canEditSharedDeck
    ? " Нажмите на слово, чтобы перевести и добавить карточку."
    : " Добавить их может администратор колоды.");
}

function updateAutomaticDependencies() {
  window.clearTimeout(dependencyUpdateTimer);
  dependencyUpdateTimer = null;
  if (!wordDeck) {
    els.cardDependencyStatus.textContent = "Словарь загружается — зависимости появятся автоматически.";
    return;
  }
  const tokens = dependencyTokensForCard(els.cardWord.value, els.cardTranslations.value);
  const previousAuto = new Set(editingAutoChildIds);
  const manualIds = editingChildIds.filter((id) => !previousAuto.has(id));
  const found = [];
  const missing = [];
  const lookup = createAutomaticDependencyLookup(els.cardEditId.value);
  tokens.forEach((token) => {
    const card = findAutomaticDependency(token, els.cardEditId.value, lookup);
    if (card) found.push(card.id);
    else missing.push(token);
  });
  editingAutoChildIds = [...new Set(found)];
  editingMissingDependencies = [...new Set(missing)];
  editingChildIds = [...new Set([...manualIds, ...editingAutoChildIds])];
  if (!tokens.length) {
    els.cardDependencyStatus.textContent = "Английские слова на обеих сторонах будут найдены автоматически.";
  } else if (editingMissingDependencies.length) {
    renderMissingDependencyButtons(editingMissingDependencies);
  } else {
    els.cardDependencyStatus.textContent = `Автоматически найдено связанных карточек: ${editingAutoChildIds.length}.`;
  }
  renderLinkEditor();
}

function renderLinkEditor() {
  els.cardLinkSelected.replaceChildren();
  editingChildIds = [...new Set(editingChildIds)].filter((id) => findWordCard(id));
  editingChildIds.forEach((cardId) => {
    const card = findWordCard(cardId);
    if (!card) return;
    const automatic = editingAutoChildIds.includes(cardId);
    const chip = createRelationButton(card, () => {
      if (automatic) return;
      editingChildIds = editingChildIds.filter((id) => id !== cardId);
      renderLinkEditor();
      renderLinkSearchResults();
    }, !automatic);
    if (automatic) {
      chip.classList.add("automatic");
      chip.title = "Найдена автоматически из английского текста";
    }
    els.cardLinkSelected.append(chip);
  });
  if (!editingChildIds.length) {
    const empty = document.createElement("span");
    empty.className = "link-editor-empty";
    empty.textContent = "Связанные карточки пока не выбраны";
    els.cardLinkSelected.append(empty);
  }
}

function renderLinkSearchResults() {
  els.cardLinkResults.replaceChildren();
  const query = normalizeWordAnswer(els.cardLinkSearch.value);
  if (!query) return;
  const editingId = els.cardEditId.value;
  const matches = allWordCards().filter((card) => {
    if (card.id === editingId || editingChildIds.includes(card.id)) return false;
    return [effectiveWord(card), ...effectiveTranslations(card)]
      .map(normalizeWordAnswer)
      .join(" ")
      .includes(query);
  }).slice(0, 8);
  matches.forEach((card) => {
    els.cardLinkResults.append(createRelationButton(card, () => {
      editingChildIds.push(card.id);
      els.cardLinkSearch.value = "";
      renderLinkEditor();
      renderLinkSearchResults();
    }));
  });
  if (!matches.length) {
    const empty = document.createElement("span");
    empty.className = "link-editor-empty";
    empty.textContent = "Ничего не найдено";
    els.cardLinkResults.append(empty);
  }
}

function cardLinkCreatesCycle(cardId, childId, visited = new Set()) {
  if (childId === cardId) return true;
  if (visited.has(childId)) return false;
  visited.add(childId);
  return childIdsFor(childId).some((nextId) => cardLinkCreatesCycle(cardId, nextId, visited));
}

function persistCardLinks(cardId, updatedAt = Date.now()) {
  const childIds = [...new Set(editingChildIds)].filter((id) => (
    id !== cardId && !cardLinkCreatesCycle(cardId, id)
  ));
  wordLinks[cardId] = {
    childIds,
    automaticChildIds: editingAutoChildIds.filter((id) => childIds.includes(id)),
    updatedAt,
  };
  saveWordLinks();
}

function updateAutomaticLinksFromCardText(cardId, front, back, previousFront, previousBack, updatedAt = Date.now()) {
  const existingIds = customChildIdsFor(cardId);
  const storedAutomaticIds = storedAutomaticChildIdsFor(cardId);
  const previousAutomaticIds = storedAutomaticIds || automaticDependencyIds(previousFront, previousBack, cardId);
  const manualIds = existingIds.filter((id) => !previousAutomaticIds.includes(id));
  const automaticIds = automaticDependencyIds(front, back, cardId);
  const childIds = [...new Set([...manualIds, ...automaticIds])].filter((id) => (
    id !== cardId && !cardLinkCreatesCycle(cardId, id)
  ));
  wordLinks[cardId] = {
    childIds,
    automaticChildIds: automaticIds.filter((id) => childIds.includes(id)),
    updatedAt,
  };
  saveWordLinks();
}

function resolveWaitingCustomCards() {
  const now = Date.now();
  let wordsChanged = false;
  let linksChanged = false;
  Object.values(customWords).forEach((card) => {
    if (!card || card.deleted || !card.unresolvedDependencies?.length) return;
    const resolvedIds = [];
    const remaining = [];
    const lookup = createAutomaticDependencyLookup(card.id);
    card.unresolvedDependencies.forEach((token) => {
      const dependency = findAutomaticDependency(token, card.id, lookup);
      if (dependency) resolvedIds.push(dependency.id);
      else remaining.push(token);
    });
    if (!resolvedIds.length) return;
    customWords[card.id] = { ...card, unresolvedDependencies: remaining, updatedAt: now };
    const existing = customChildIdsFor(card.id);
    const existingAutomatic = storedAutomaticChildIdsFor(card.id) || [];
    wordLinks[card.id] = {
      childIds: [...new Set([...existing, ...resolvedIds])],
      automaticChildIds: [...new Set([...existingAutomatic, ...resolvedIds])],
      updatedAt: now,
    };
    wordsChanged = true;
    linksChanged = true;
  });
  if (wordsChanged) saveCustomWords();
  if (linksChanged) saveWordLinks();
}

function beginCardEdit(cardId) {
  if (!canEditSharedDeck) return;
  pendingCardInsertPosition = null;
  const card = findWordCard(cardId);
  if (!card) return;
  els.cardEditId.value = card.id;
  editingChildIds = customChildIdsFor(card.id);
  editingAutoChildIds = (storedAutomaticChildIdsFor(card.id) || automaticDependencyIds(
    effectiveWord(card),
    effectiveTranslations(card).join("\n"),
    card.id,
  )).filter((id) => editingChildIds.includes(id));
  editingMissingDependencies = [];
  els.cardWord.value = effectiveWord(card);
  els.cardTranslations.value = effectiveTranslations(card).join("\n");
  els.cardMarkdown.checked = usesMarkdown(card);
  els.cardDirection.value = cardSettingOverride(card, "directionOverride", CARD_DIRECTIONS);
  els.cardAnswerMode.value = cardSettingOverride(card, "answerModeOverride", CARD_ANSWER_MODES);
  els.cardCoursePosition.value = coursePositionOverride(card) ?? "";
  els.cardPositionSettings.open = coursePositionOverride(card) !== null;
  els.cardWaitDependencies.checked = followsWithDependencies(card);
  els.cardFormTitle.textContent = "Изменить карточку";
  els.cardSave.textContent = "Сохранить";
  els.cardFormCancel.hidden = false;
  setCardFormMessage();
  els.cardLinkSearch.value = "";
  renderLinkEditor();
  updateAutomaticDependencies();
  renderLinkSearchResults();
  els.cardManager.open = true;
  lastAnalyzedCardWord = normalizeWordAnswer(els.cardWord.value);
  updateCardWordAnalysis();
  inlineCardEditId = card.id;
  inlineCardInsertPosition = null;
  renderCardList();
  els.cardWord.focus();
}

function coursePreviewEntries() {
  const baseCards = allWordCards();
  const trainableIds = new Set(baseCards
    .filter((card) => !card.subcardOnly || card.irregularForms)
    .map((card) => card.id));
  const emittedIds = new Set();
  const entries = [];

  const appendCard = (card, insertPositionAfterRoot, dependencyOf = null, depth = 0) => {
    if (!card || emittedIds.has(card.id)) return;
    emittedIds.add(card.id);
    entries.push({ card, insertPositionAfterRoot, dependencyOf, depth });
    if (!followsWithDependencies(card)) return;
    childIdsFor(card.id).forEach((childId) => {
      const child = findWordCard(childId);
      if (!child || !trainableIds.has(child.id) || srsData.states[wordStateKey(child)]) return;
      appendCard(child, insertPositionAfterRoot, card.id, depth + 1);
    });
  };

  let trainableCardsSeen = 0;
  baseCards.forEach((card) => {
    const trainable = trainableIds.has(card.id);
    const insertPositionAfterRoot = trainableCardsSeen + (trainable ? 2 : 1);
    appendCard(card, insertPositionAfterRoot);
    if (trainable) trainableCardsSeen += 1;
  });
  return entries;
}

function createCardListItem(entry) {
  const { card, dependencyOf, depth } = entry;
  const item = document.createElement("article");
  item.className = "card-list-item";
  if (dependencyOf) {
    item.classList.add("dependency-preview", `dependency-depth-${Math.min(depth, 3)}`);
  }

  const text = document.createElement("div");
  if (dependencyOf) {
    const dependencyLabel = document.createElement("span");
    const parent = findWordCard(dependencyOf);
    dependencyLabel.className = "dependency-preview-label";
    dependencyLabel.textContent = `Пойдёт следом за «${parent ? effectiveWord(parent) : "связанной карточкой"}»`;
    text.append(dependencyLabel);
  }
  const word = document.createElement("strong");
  word.textContent = effectiveWord(card);
  const translations = document.createElement("p");
  const translationText = effectiveTranslations(card).join(usesMarkdown(card) ? " " : " · ");
  translations.textContent = usesMarkdown(card)
    ? translationText.replace(/```[\s\S]*?```/g, " [код] ").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim()
    : translationText;
  const meta = document.createElement("span");
  const state = srsData.states[wordStateKey(card)];
  const linkCount = childIdsFor(card.id).length;
  const cardKind = card.irregularForms ? "Формы глагола" : (card.custom ? "Своя карточка" : `№ ${card.rank}`);
  const frequencyMeta = card.custom && isSingleEnglishWord(effectiveWord(card))
    ? ` · ${formatFrequencyRank(Number(card.frequencyRank) || frequencyRankForWord(effectiveWord(card)))}`
    : "";
  const coursePosition = coursePositionOverride(card);
  const positionMeta = coursePosition === null ? "" : ` · позиция курса: ${coursePosition}`;
  const followMeta = followsWithDependencies(card) && linkCount ? " · новые связи идут следом" : "";
  const learningStatus = card.subcardOnly && !card.irregularForms
    ? "подкарточка"
    : (state ? "уже изучается" : "новая");
  meta.textContent = `${cardKind}${frequencyMeta}${positionMeta}${followMeta} · ${learningStatus} · связей: ${linkCount}`;
  text.append(word, translations, meta);

  const actions = document.createElement("div");
  actions.className = "card-list-actions";
  if (canEditSharedDeck) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "small-button secondary";
    edit.textContent = "Изменить";
    edit.addEventListener("click", () => beginCardEdit(card.id));
    actions.append(edit);
  }
  if (canEditSharedDeck && card.custom) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "small-button danger";
    remove.textContent = "Удалить";
    remove.addEventListener("click", () => {
      if (!window.confirm(`Удалить карточку «${effectiveWord(card)}»?`)) return;
      const now = Date.now();
      customWords[card.id] = { ...card, deleted: true, updatedAt: now };
      saveCustomWords();
      wordLinks[card.id] = { childIds: [], deleted: true, updatedAt: now };
      saveWordLinks();
      if (currentWord?.id === card.id) {
        currentWord = null;
        if (activeDeckId === WORD_DECK_ID) createWordCard();
      }
      resetCardForm();
      renderCardList();
    });
    actions.append(remove);
  }

  const isInlineEdit = inlineCardEditId === card.id;
  if (!isInlineEdit) item.append(text);
  if (canEditSharedDeck && !isInlineEdit) item.append(actions);
  if (isInlineEdit) {
    els.cardForm.classList.add("card-form-inline");
    item.append(els.cardForm);
  }
  return item;
}

function beginCardInsert(coursePosition) {
  if (!canEditSharedDeck) return;
  resetCardForm();
  pendingCardInsertPosition = coursePosition;
  els.cardCoursePosition.value = String(coursePosition);
  els.cardManager.open = true;
  setCardFormMessage(`Новая карточка будет вставлена сюда — позиция курса ${coursePosition}.`);
  inlineCardInsertPosition = coursePosition;
  inlineCardEditId = null;
  renderCardList();
  els.cardWord.focus();
}

function makeRoomAtCoursePosition(coursePosition, updatedAt) {
  let customChanged = false;
  let overridesChanged = false;
  allWordCards().forEach((card) => {
    const position = coursePositionOverride(card);
    if (position === null || position < coursePosition) return;
    if (card.custom) {
      customWords[card.id] = { ...card, coursePosition: position + 1, updatedAt };
      customChanged = true;
    } else {
      wordOverrides[card.id] = {
        ...(wordOverrides[card.id] || {}),
        coursePosition: position + 1,
        updatedAt,
      };
      overridesChanged = true;
    }
  });
  if (customChanged) saveCustomWords();
  if (overridesChanged) saveWordOverrides();
}

function createCardInsertControl(coursePosition) {
  const row = document.createElement("div");
  row.className = "card-insert-row";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "card-insert-button";
  button.textContent = "+";
  button.title = "Добавить карточку сюда";
  button.setAttribute("aria-label", `Добавить карточку на позицию ${coursePosition}`);
  button.addEventListener("click", () => beginCardInsert(coursePosition));
  row.append(button);
  if (inlineCardInsertPosition === coursePosition) {
    els.cardForm.classList.add("card-form-inline");
    row.append(els.cardForm);
  }
  return row;
}

function renderCardList() {
  if (!els.cardList) return;
  if (!els.cardManager.open) return;
  restoreCardFormLocation();
  const query = normalizeWordAnswer(els.cardSearch.value);
  const sequence = coursePreviewEntries();
  const entries = sequence.filter(({ card }) => {
    if (!query) return true;
    const searchable = [effectiveWord(card), ...effectiveTranslations(card)]
      .map(normalizeWordAnswer)
      .join(" ");
    return searchable.includes(query);
  });
  const pageCount = Math.max(1, Math.ceil(entries.length / CARD_LIST_PAGE_SIZE));
  cardListPage = Math.max(0, Math.min(cardListPage, pageCount - 1));
  const pageStart = cardListPage * CARD_LIST_PAGE_SIZE;
  const visible = entries.slice(pageStart, pageStart + CARD_LIST_PAGE_SIZE);
  const content = document.createDocumentFragment();
  if (canEditSharedDeck && !query && cardListPage === 0) content.append(createCardInsertControl(1));
  visible.forEach((entry, localIndex) => {
    content.append(createCardListItem(entry));
    if (!canEditSharedDeck || query) return;
    const sequenceIndex = pageStart + localIndex;
    const nextEntry = sequence[sequenceIndex + 1];
    const groupEndsHere = !nextEntry || nextEntry.depth === 0;
    if (groupEndsHere) content.append(createCardInsertControl(entry.insertPositionAfterRoot));
  });
  els.cardList.replaceChildren(content);
  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "card-list-empty";
    empty.textContent = wordDeck ? "Карточки не найдены." : "Словарь загружается…";
    els.cardList.append(empty);
  }
  const customCount = activeCustomWords().length;
  const dependentCount = sequence.filter((entry) => entry.dependencyOf).length;
  els.cardListCount.textContent = `Всего: ${sequence.length}. Своих: ${customCount}. Следом по связям: ${dependentCount}. Найдено: ${entries.length}.`;
  els.cardPageStatus.textContent = `${cardListPage + 1} из ${pageCount}`;
  els.cardPagePrev.disabled = cardListPage === 0;
  els.cardPageNext.disabled = cardListPage >= pageCount - 1;
}

function createWordCard() {
  commitPendingWordGrade();
  closeGraphBrowser();
  window.clearTimeout(wordResultScrollTimer);
  wordResultScrollTimer = null;
  window.clearTimeout(nextProblemTimer);
  nextProblemTimer = null;
  answered = false;
  els.wordFeedback.textContent = "\u00a0";
  els.wordFeedback.className = "feedback";
  els.wordAnswerPanel.hidden = true;
  els.wordInputForm.hidden = true;
  els.wordInput.value = "";
  els.wordInput.disabled = false;
  els.wordDontKnow.disabled = false;
  els.wordNext.hidden = true;
  els.wordGrades.forEach((button) => button.classList.remove("selected"));
  els.wordEdit.hidden = true;
  els.wordEditor.hidden = true;
  els.wordReveal.hidden = false;
  if (!wordDeck) {
    els.wordPrompt.textContent = "Загрузка…";
    els.wordRank.textContent = "Подготавливаем встроенную колоду";
    els.wordReveal.disabled = true;
    return;
  }
  currentWord = pickWordCard();
  if (!currentWord) {
    els.wordPrompt.textContent = "Нет карточек";
    els.wordRank.textContent = "";
    els.wordReveal.disabled = true;
    return;
  }
  currentWordDirection = chooseCardDirection(currentWord);
  renderCurrentWordText();
  renderCurrentWordRelations();
  const isNew = !srsData.states[wordStateKey(currentWord)];
  const position = currentWord.irregularForms
    ? "Три формы неправильного глагола"
    : (currentWord.custom
      ? (isSingleEnglishWord(effectiveWord(currentWord))
        ? `Своя карточка · ${formatFrequencyRank(Number(currentWord.frequencyRank) || frequencyRankForWord(effectiveWord(currentWord)))}`
        : "Своя карточка")
      : `№ ${currentWord.rank} из ${trainableWordCards().length}`);
  const manualPosition = coursePositionOverride(currentWord);
  const positionLabel = manualPosition === null ? position : `Позиция курса № ${manualPosition}`;
  els.wordRank.textContent = `${positionLabel} · ${isNew ? "новая" : "повторение"}`;
  els.wordReveal.disabled = false;
  els.wordEdit.hidden = !canEditSharedDeck;
  els.wordEditor.hidden = true;
  renderWordGradeIntervals();
  const useInput = shouldTypeWordAnswer();
  updateWordInputLabel();
  els.wordInputForm.hidden = !useInput;
  els.wordReveal.hidden = useInput;
  if (useInput) {
    startProblemTimer();
    els.wordInput.focus();
  }
}

function renderWordGradeIntervals() {
  if (!currentWord) return;
  const now = Date.now();
  const deckModel = getDeckModel(WORD_DECK_ID);
  const key = wordStateKey(currentWord);
  const initialState = srsData.states[key] || { ...SRS.defaultState(now), d: currentWord.d || 1 };
  els.wordGrades.forEach((button) => {
    const output = button.querySelector("[data-grade-interval]");
    if (!output) return;
    if (!srsData.settings.enabled) {
      output.textContent = "без повтора";
      return;
    }
    const { newState } = SRS.applyAnswer(
      initialState,
      Number(button.dataset.quality),
      srsData.settings,
      deckModel.logK,
      now,
      deckModel,
    );
    output.textContent = `через ${formatInterval(newState.due - now)}`;
  });
}

function checkTypedWordAnswer(force = false) {
  if (answered || !currentWord || !shouldTypeWordAnswer()) return;
  const typed = normalizeTypedWordAnswer(els.wordInput.value);
  if (!typed) return;
  const expected = expectedWordAnswers();
  const exact = expected.find((answer) => answer === typed);
  if (exact) {
    const quality = automaticWordQuality(getResponseTime(), exact.length);
    showTypedWordResult(quality, true, "Верно.");
    return;
  }
  if (!force) return;
  const closest = expected
    .map((answer) => ({ answer, distance: editDistance(typed, answer) }))
    .sort((left, right) => left.distance - right.distance)[0];
  if (closest?.distance === 1 && closest.answer.length >= 4) {
    showTypedWordResult(0.5, true, "Похоже на небольшую опечатку.");
  } else {
    showTypedWordResult(0, false, "Ответ не совпал.");
  }
}

function updateWordSrs(quality) {
  if (!currentWord) return;
  const now = Date.now();
  const key = wordStateKey(currentWord);
  if (!srsData.settings.enabled) {
    srsData.states[key] = {
      ...SRS.defaultState(now),
      d: currentWord.d || 1,
      n: 1,
      reps: 1,
      last: now,
      due: now + 100 * 365 * 24 * 60 * 60 * 1000,
    };
    saveSrsData();
    return;
  }
  const deckModel = getDeckModel(WORD_DECK_ID);
  const initialState = srsData.states[key] || { ...SRS.defaultState(now), d: currentWord.d || 1 };
  const { newState, sample } = SRS.applyAnswer(
    initialState,
    quality,
    srsData.settings,
    deckModel.logK,
    now,
    deckModel,
  );
  srsData.states[key] = newState;
  newState._updatedAt = now;
  if (sample && srsData.settings.enableKTraining) {
    deckModel.gradSum += sample.grad;
    deckModel.count += 1;
    deckModel._updatedAt = now;
    if (SRS.maybeTrainK(deckModel, getDeckStates(WORD_DECK_ID), srsData.settings)) {
      deckModel._updatedAt = now;
      syncSrsKUi();
    }
  }
  saveSrsData();
}

function gradeWord(quality) {
  if (pendingWordQuality !== null) {
    selectPendingWordQuality(quality);
    els.wordFeedback.textContent = `Оценка изменена: ${qualityLabel(quality)}.`;
    els.wordFeedback.className = `feedback ${quality > 0 ? "correct" : "incorrect"}`;
    return;
  }
  if (answered || els.wordAnswerPanel.hidden) return;
  answered = true;
  updateWordSrs(quality);
  enqueueNewDependencies(currentWord);
  stats.total += 1;
  if (quality <= 0) {
    stats.streak = 0;
    els.wordFeedback.textContent = "Слово скоро повторится.";
    els.wordFeedback.classList.add("incorrect");
  } else {
    stats.correct += 1;
    stats.streak += 1;
    els.wordFeedback.textContent = "Ответ сохранён.";
    els.wordFeedback.classList.add("correct");
  }
  stats.updatedAt = Date.now();
  renderStats();
  nextProblemTimer = window.setTimeout(createProblem, 600);
}

function createProblem() {
  if (activeDeckId === WORD_DECK_ID) createWordCard();
  else createMathProblem();
}

function renderStats(notify = true) {
  els.correct.textContent = stats.correct;
  els.streak.textContent = stats.streak;
  els.total.textContent = stats.total;
  localStorage.setItem("math-trainer-stats", JSON.stringify(stats));
  if (notify) notifyLocalDataChanged();
}

function saveSrsData() {
  localStorage.setItem(SRS_STORAGE_KEY, JSON.stringify(srsData));
  notifyLocalDataChanged();
}

function notifyLocalDataChanged() {
  window.dispatchEvent(new CustomEvent("trainer-data-changed"));
}

function gradeAnswer(isCorrect, responseTime) {
  if (!isCorrect) return { quality: 0, pace: "wrong" };
  const group = bucketKey(current);
  const samples = srsData.timing[group] || [];
  const baseline = samples.length >= 5 ? median(samples) : defaultMedianMs[current.operation];
  let quality = 0.75;
  let pace = "normal";

  if (responseTime <= baseline * 0.75) {
    quality = 1;
    pace = "fast";
  } else if (responseTime > baseline * 2.5) {
    quality = 0.25;
    pace = "very-slow";
  } else if (responseTime > baseline * 1.5) {
    quality = 0.5;
    pace = "slow";
  }

  srsData.timing[group] = [...samples, Math.round(responseTime)].slice(-MAX_BUCKET_SAMPLES);
  srsData.timingUpdatedAt[group] = Date.now();
  return { quality, pace };
}

function updateSrs(grade) {
  if (!srsData.settings.enabled) {
    saveSrsData();
    return;
  }
  const now = Date.now();
  const deckModel = getDeckModel("math");
  const oldState = srsData.states[current.key] || SRS.defaultState(now);
  const { newState, sample } = SRS.applyAnswer(
    oldState,
    grade.quality,
    srsData.settings,
    deckModel.logK,
    now,
    deckModel,
  );
  srsData.cards[current.key] = {
    left: current.left,
    right: current.right,
    operation: current.operation,
    result: current.result,
  };
  srsData.states[current.key] = newState;
  newState._updatedAt = now;

  if (sample && srsData.settings.enableKTraining) {
    deckModel.gradSum += sample.grad;
    deckModel.count += 1;
    deckModel._updatedAt = now;
    if (SRS.maybeTrainK(deckModel, getDeckStates("math"), srsData.settings)) {
      deckModel._updatedAt = now;
      syncSrsKUi();
    }
  }
  saveSrsData();
}

function renderSrsChart(k = Number(els.srsK.value)) {
  const safeK = clampNumber(k, 0.1, 2, SRS.START_K);
  const logK = Math.log(safeK);
  const pTarget = clampNumber(els.srsPTarget.value, 0.7, 0.95, 0.75);
  const deckModel = getDeckModel();
  const width = 640;
  const height = 220;
  const padding = 22;
  const maxN = 20;
  const points = Array.from({ length: 101 }, (_, index) => {
    const n = (index / 100) * maxN;
    return { n, strength: SRS.srsStrength(n, logK, pTarget, deckModel.curveB) };
  });
  const maxStrength = SRS.srsStrength(1000, logK, pTarget, deckModel.curveB);
  const x = (n) => padding + (n / maxN) * (width - padding * 2);
  const y = (strength) => height - padding - (strength / maxStrength) * (height - padding * 2);
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(point.n).toFixed(2)},${y(point.strength).toFixed(2)}`).join(" ");
  els.srsChart.innerHTML = `<line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="#c9c1d9" /><path d="${path}" fill="none" stroke="#6750a4" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" /><text x="${padding}" y="${height - 5}" fill="#6b6672" font-size="12">0</text><text x="${width - padding}" y="${height - 5}" text-anchor="end" fill="#6b6672" font-size="12">20 повторений</text>`;
  els.srsIntervals.innerHTML = Array.from({ length: maxN }, (_, index) => {
    const n = index + 1;
    const intervalDays = SRS.intervalDaysForRepetition(n, 1, logK, pTarget, deckModel);
    return `<div class="srs-interval"><span>${n}-е</span><strong>${formatInterval(intervalDays * 86400000)}</strong></div>`;
  }).join("");
}

function syncSrsKUi() {
  const k = Math.exp(getDeckModel().logK);
  els.srsK.value = k;
  els.srsKValue.textContent = k.toFixed(6);
  renderSrsChart(k);
}

function checkAnswer() {
  if (answered) return;
  const value = Number(els.answer.value);
  if (!Number.isFinite(value)) return;

  answered = true;
  const isCorrect = value === current.result;
  const grade = gradeAnswer(isCorrect, getResponseTime());
  updateSrs(grade);
  stats.total += 1;

  if (isCorrect) {
    stats.correct += 1;
    stats.streak += 1;
    if (!srsData.settings.enabled) {
      els.feedback.textContent = "Верно! Отличная работа.";
    } else if (grade.pace === "fast") {
      els.feedback.textContent = "Верно! Очень быстро.";
    } else if (grade.pace === "slow" || grade.pace === "very-slow") {
      els.feedback.textContent = "Верно! Этот пример повторим раньше.";
    } else {
      els.feedback.textContent = "Верно! Отличная работа.";
    }
    els.feedback.classList.add("correct");
  } else {
    stats.streak = 0;
    els.feedback.textContent = `Почти! Правильный ответ: ${current.result}`;
    els.feedback.classList.add("incorrect");
  }

  stats.updatedAt = Date.now();

  els.answer.disabled = true;
  renderStats();
  nextProblemTimer = window.setTimeout(createProblem, 1000);
}

function syncSrsSettingsUi() {
  const settings = srsData.settings;
  els.srsEnabled.checked = settings.enabled;
  els.srsParameters.hidden = !settings.enabled;
  els.srsPTarget.value = settings.pTarget;
  els.srsLambda.value = settings.lambdaStat;
  els.srsLearningRate.value = settings.lrLogK;
  els.srsBatchSize.value = settings.batchSize;
  els.srsQualityCeiling.value = settings.qCeil100;
  syncSrsKUi();
  els.srsTrainK.checked = settings.enableKTraining;
}

function syncDeckUi() {
  const isEnglish = activeDeckId === WORD_DECK_ID;
  els.deckSelect.value = activeDeckId;
  els.mathSettings.hidden = isEnglish;
  els.wordSettings.hidden = !isEnglish;
  els.mathCard.hidden = isEnglish;
  els.wordCard.hidden = !isEnglish;
  els.wordDirection.value = wordDirection;
  els.wordAnswerMode.value = wordAnswerMode;
  els.srsKDeckName.textContent = DECK_NAMES[activeDeckId];
  els.deckEyebrow.textContent = isEnglish ? "Тренажёр английских слов" : "Математический тренажёр";
  syncSrsSettingsUi();
}

async function loadWordDeck() {
  try {
    const [wordsResponse, frequencyResponse] = await Promise.all([
      fetch("./words.json"),
      fetch("./word-frequency-index.json").catch(() => null),
    ]);
    if (!wordsResponse.ok) throw new Error(`words.json: HTTP ${wordsResponse.status}`);
    wordDeck = await wordsResponse.json();
    if (frequencyResponse?.ok) {
      const frequencyIndex = await frequencyResponse.json();
      wordFrequencyRanks = new Map((frequencyIndex.words || []).map((word, index) => [normalizeWordAnswer(word), index + 1]));
      knownWordLemmas = new Set((frequencyIndex.lemmas || []).map(normalizeWordAnswer));
      wordFormLemmas = new Map(Object.entries(frequencyIndex.forms || {}).map(([form, lemma]) => [normalizeWordAnswer(form), normalizeWordAnswer(lemma)]));
      wordFrequencyIndexReady = true;
    } else if (frequencyResponse) {
      console.warn(`word-frequency-index.json: HTTP ${frequencyResponse.status}`);
    }
    try {
      const irregularResponse = await fetch("./irregular-verbs.json");
      if (!irregularResponse.ok) throw new Error(`HTTP ${irregularResponse.status}`);
      installIrregularVerbs(wordDeck, await irregularResponse.json());
    } catch (irregularError) {
      console.warn("Подкарточки неправильных глаголов временно недоступны:", irregularError);
    }
    renderCardList();
    renderLinkEditor();
    renderLinkSearchResults();
    updateAutomaticDependencies();
    updateCardWordAnalysis();
    if (activeDeckId === WORD_DECK_ID) createWordCard();
  } catch (error) {
    els.wordPrompt.textContent = "Не удалось загрузить колоду";
    els.wordRank.textContent = "Обновите страницу после подключения к интернету.";
    els.wordReveal.disabled = true;
    console.error(error);
  }
}

function saveSrsSettingsFromUi() {
  const previousPTarget = srsData.settings.pTarget;
  const deckModel = getDeckModel();
  const previousLogK = deckModel.logK;
  srsData.settings = {
    enabled: els.srsEnabled.checked,
    pTarget: clampNumber(els.srsPTarget.value, 0.7, 0.95, 0.75),
    lambdaStat: clampNumber(els.srsLambda.value, 0, 0.999, 0.15),
    lrLogK: clampNumber(els.srsLearningRate.value, 0.001, 0.2, 0.05),
    batchSize: Math.round(clampNumber(els.srsBatchSize.value, 5, 100, 20)),
    enableKTraining: els.srsTrainK.checked,
    qCeil100: clampNumber(els.srsQualityCeiling.value, 0.5, 0.99, 0.875),
    _updatedAt: Date.now(),
  };
  const k = clampNumber(els.srsK.value, 0.1, 2, SRS.START_K);
  deckModel.logK = Math.log(k);
  deckModel._updatedAt = Date.now();
  if (deckModel.logK !== previousLogK) {
    deckModel.gradSum = 0;
    deckModel.count = 0;
  }
  if (previousPTarget !== srsData.settings.pTarget || previousLogK !== deckModel.logK) {
    SRS.recalibrateAll(getDeckStates(), deckModel.logK, srsData.settings, deckModel);
  }
  saveSrsData();
  syncSrsSettingsUi();
}

function recordTimestamp(value, fallback = 0) {
  return Number(value?._updatedAt ?? value?.updatedAt ?? fallback) || 0;
}

function newerRecord(localValue, remoteValue, fallbackLocal = 0, fallbackRemote = 0) {
  if (!remoteValue || typeof remoteValue !== "object") return localValue;
  if (!localValue || typeof localValue !== "object") return remoteValue;
  return recordTimestamp(remoteValue, fallbackRemote) > recordTimestamp(localValue, fallbackLocal)
    ? remoteValue
    : localValue;
}

function exportSyncPayload() {
  return {
    version: 4,
    srsData,
    stats,
    preferences: {
      activeDeckId,
      wordDirection,
      wordAnswerMode,
      updatedAt: preferencesUpdatedAt,
    },
    mathPreferences,
    wordOverrides,
    customWords,
    wordLinks,
  };
}

function mergeSyncPayload(remotePayload) {
  if (!remotePayload || typeof remotePayload !== "object") return false;
  const remoteSrs = remotePayload.srsData && typeof remotePayload.srsData === "object"
    ? remotePayload.srsData
    : {};
  const resetAt = Math.max(Number(srsData.resetAt) || 0, Number(remoteSrs.resetAt) || 0);
  const mergedStates = {};
  const mergedCards = {};
  const stateKeys = new Set([...Object.keys(srsData.states || {}), ...Object.keys(remoteSrs.states || {})]);
  stateKeys.forEach((key) => {
    const localState = srsData.states?.[key];
    const remoteState = remoteSrs.states?.[key];
    const localTime = recordTimestamp(localState, localState?.last);
    const remoteTime = recordTimestamp(remoteState, remoteState?.last);
    const chosenRemote = remoteTime > localTime;
    const chosen = chosenRemote ? remoteState : localState;
    if (!chosen || Math.max(localTime, remoteTime) <= resetAt) return;
    mergedStates[key] = SRS.normalizeState(chosen, Date.now());
    mergedCards[key] = (chosenRemote ? remoteSrs.cards?.[key] : srsData.cards?.[key])
      || remoteSrs.cards?.[key]
      || srsData.cards?.[key];
  });

  const mergedModels = {};
  const modelKeys = new Set([...Object.keys(srsData.deckModels || {}), ...Object.keys(remoteSrs.deckModels || {})]);
  modelKeys.forEach((key) => {
    mergedModels[key] = newerRecord(srsData.deckModels?.[key], remoteSrs.deckModels?.[key]);
  });

  const mergedTiming = {};
  const mergedTimingUpdatedAt = {};
  const timingKeys = new Set([...Object.keys(srsData.timing || {}), ...Object.keys(remoteSrs.timing || {})]);
  timingKeys.forEach((key) => {
    const localTime = Number(srsData.timingUpdatedAt?.[key]) || 0;
    const remoteTime = Number(remoteSrs.timingUpdatedAt?.[key]) || 0;
    const time = Math.max(localTime, remoteTime);
    if (time <= resetAt) return;
    mergedTiming[key] = remoteTime > localTime ? remoteSrs.timing[key] : srsData.timing[key];
    mergedTimingUpdatedAt[key] = time;
  });

  const localQueueTime = Number(srsData.dependencyQueueUpdatedAt) || 0;
  const remoteQueueTime = Number(remoteSrs.dependencyQueueUpdatedAt) || 0;
  const dependencyQueueUpdatedAt = Math.max(localQueueTime, remoteQueueTime);
  const dependencyQueue = dependencyQueueUpdatedAt <= resetAt
    ? []
    : (remoteQueueTime > localQueueTime ? remoteSrs.dependencyQueue : srsData.dependencyQueue);
  const dependencyIntroductions = {};
  const introductionKeys = new Set([
    ...Object.keys(srsData.dependencyIntroductions || {}),
    ...Object.keys(remoteSrs.dependencyIntroductions || {}),
  ]);
  introductionKeys.forEach((key) => {
    const introduction = newerRecord(
      srsData.dependencyIntroductions?.[key],
      remoteSrs.dependencyIntroductions?.[key],
    );
    if (recordTimestamp(introduction) > resetAt) dependencyIntroductions[key] = introduction;
  });

  srsData = {
    ...srsData,
    resetAt,
    settings: newerRecord(srsData.settings, remoteSrs.settings),
    deckModels: mergedModels,
    states: mergedStates,
    cards: mergedCards,
    timing: mergedTiming,
    timingUpdatedAt: mergedTimingUpdatedAt,
    dependencyQueue: Array.isArray(dependencyQueue) ? dependencyQueue : [],
    dependencyQueueUpdatedAt,
    dependencyIntroductions,
  };
  stats = newerRecord(stats, remotePayload.stats);

  const localPreferences = { activeDeckId, wordDirection, wordAnswerMode, updatedAt: preferencesUpdatedAt };
  const mergedPreferences = newerRecord(localPreferences, remotePayload.preferences);
  const preferencesChanged = mergedPreferences !== localPreferences;
  activeDeckId = mergedPreferences.activeDeckId === WORD_DECK_ID ? WORD_DECK_ID : "math";
  wordDirection = ["both", "english-first", "russian-first"].includes(mergedPreferences.wordDirection)
    ? mergedPreferences.wordDirection
    : "both";
  wordAnswerMode = ["russian-input", "always-input", "cards"].includes(mergedPreferences.wordAnswerMode)
    ? mergedPreferences.wordAnswerMode
    : "russian-input";
  preferencesUpdatedAt = Number(mergedPreferences.updatedAt) || 0;
  mathPreferences = newerRecord(mathPreferences, remotePayload.mathPreferences);

  const remoteOverrides = remotePayload.wordOverrides && typeof remotePayload.wordOverrides === "object"
    ? remotePayload.wordOverrides
    : {};
  const mergedOverrides = {};
  new Set([...Object.keys(wordOverrides), ...Object.keys(remoteOverrides)]).forEach((key) => {
    mergedOverrides[key] = newerRecord(wordOverrides[key], remoteOverrides[key]);
  });
  wordOverrides = mergedOverrides;

  const remoteCustomWords = remotePayload.customWords && typeof remotePayload.customWords === "object"
    ? remotePayload.customWords
    : {};
  const mergedCustomWords = {};
  new Set([...Object.keys(customWords), ...Object.keys(remoteCustomWords)]).forEach((key) => {
    mergedCustomWords[key] = newerRecord(customWords[key], remoteCustomWords[key]);
  });
  customWords = mergedCustomWords;

  const remoteWordLinks = remotePayload.wordLinks && typeof remotePayload.wordLinks === "object"
    ? remotePayload.wordLinks
    : {};
  const mergedWordLinks = {};
  new Set([...Object.keys(wordLinks), ...Object.keys(remoteWordLinks)]).forEach((key) => {
    mergedWordLinks[key] = newerRecord(wordLinks[key], remoteWordLinks[key]);
  });
  wordLinks = mergedWordLinks;

  localStorage.setItem(SRS_STORAGE_KEY, JSON.stringify(srsData));
  localStorage.setItem("math-trainer-stats", JSON.stringify(stats));
  localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, activeDeckId);
  localStorage.setItem(WORD_DIRECTION_STORAGE_KEY, wordDirection);
  localStorage.setItem(WORD_ANSWER_MODE_STORAGE_KEY, wordAnswerMode);
  localStorage.setItem(PREFERENCES_META_STORAGE_KEY, String(preferencesUpdatedAt));
  localStorage.setItem(MATH_SETTINGS_STORAGE_KEY, JSON.stringify(mathPreferences));
  localStorage.setItem(WORD_OVERRIDES_STORAGE_KEY, JSON.stringify(wordOverrides));
  localStorage.setItem(CUSTOM_WORDS_STORAGE_KEY, JSON.stringify(customWords));
  localStorage.setItem(WORD_LINKS_STORAGE_KEY, JSON.stringify(wordLinks));

  applyMathPreferences();
  syncDeckUi();
  renderStats(false);
  if (currentWord) currentWord = findWordCard(currentWord.id);
  renderCurrentWordText();
  renderCurrentWordRelations();
  if (graphBrowseId) renderGraphBrowser();
  renderCardList();
  renderLinkEditor();
  renderLinkSearchResults();
  if ((preferencesChanged || (activeDeckId === WORD_DECK_ID && !currentWord)) && pendingWordQuality === null) createProblem();
  return true;
}

function replaceSharedDeck(sharedDeck) {
  if (!sharedDeck || typeof sharedDeck !== "object") return false;
  wordOverrides = sharedDeck.wordOverrides && typeof sharedDeck.wordOverrides === "object"
    ? sharedDeck.wordOverrides
    : {};
  customWords = sharedDeck.customWords && typeof sharedDeck.customWords === "object"
    ? sharedDeck.customWords
    : {};
  wordLinks = sharedDeck.wordLinks && typeof sharedDeck.wordLinks === "object"
    ? sharedDeck.wordLinks
    : {};
  localStorage.setItem(WORD_OVERRIDES_STORAGE_KEY, JSON.stringify(wordOverrides));
  localStorage.setItem(CUSTOM_WORDS_STORAGE_KEY, JSON.stringify(customWords));
  localStorage.setItem(WORD_LINKS_STORAGE_KEY, JSON.stringify(wordLinks));
  if (currentWord) currentWord = findWordCard(currentWord.id);
  if (!currentWord && activeDeckId === WORD_DECK_ID && wordDeck) {
    createWordCard();
  } else {
    renderCurrentWordText();
    renderCurrentWordRelations();
  }
  if (graphBrowseId) renderGraphBrowser();
  renderCardList();
  renderLinkEditor();
  renderLinkSearchResults();
  return true;
}

async function reviewPetSuggestion(id, decision) {
  const response = await fetch(`/api/pet/suggestions/${encodeURIComponent(id)}/review`, {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });
  if (!response.ok) {
    const value = await response.json().catch(() => ({}));
    throw new Error(value.error || `HTTP ${response.status}`);
  }
  await loadPetSuggestions();
}

async function loadPetSuggestions() {
  if (!els.petSuggestionsPanel || !canEditSharedDeck) return;
  els.petSuggestionsPanel.hidden = false;
  els.petSuggestionsStatus.textContent = "Загружаем предложения…";
  try {
    const response = await fetch("/api/pet/suggestions?status=pending", { credentials: "same-origin" });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || `HTTP ${response.status}`);
    const suggestions = Array.isArray(value.suggestions) ? value.suggestions : [];
    els.petSuggestionsList.replaceChildren();
    els.petSuggestionsStatus.textContent = suggestions.length
      ? `Новых предложений: ${suggestions.length}. После принятия карточки и связи будут применены.`
      : "Новых предложений нет.";
    suggestions.forEach((suggestion) => {
      const item = document.createElement("article");
      item.className = "pet-suggestion-item";
      const title = document.createElement("strong");
      title.textContent = suggestion.word;
      const translations = document.createElement("p");
      translations.textContent = (suggestion.translations || []).join(" · ");
      const reason = document.createElement("p");
      reason.className = "settings-note";
      reason.textContent = suggestion.reason ? `Причина: ${suggestion.reason}` : "Причина не указана.";
      const actions = document.createElement("div");
      actions.className = "card-list-actions";
      const approve = document.createElement("button");
      approve.type = "button";
      approve.className = "small-button";
      approve.textContent = "Принять предложение";
      approve.addEventListener("click", async () => {
        approve.disabled = true;
        try { await reviewPetSuggestion(suggestion.id, "approve"); }
        catch (error) { approve.disabled = false; els.petSuggestionsStatus.textContent = error.message; }
      });
      const reject = document.createElement("button");
      reject.type = "button";
      reject.className = "small-button danger";
      reject.textContent = "Отклонить";
      reject.addEventListener("click", async () => {
        reject.disabled = true;
        try { await reviewPetSuggestion(suggestion.id, "reject"); }
        catch (error) { reject.disabled = false; els.petSuggestionsStatus.textContent = error.message; }
      });
      actions.append(approve, reject);
      item.append(title, translations, reason, actions);
      els.petSuggestionsList.append(item);
    });
  } catch (error) {
    els.petSuggestionsStatus.textContent = `Не удалось загрузить предложения: ${error.message}`;
  }
}

function setDeckEditPermission(allowed) {
  canEditSharedDeck = allowed === true;
  localStorage.setItem("trainer-can-edit-deck", canEditSharedDeck ? "1" : "0");
  els.cardForm.hidden = !canEditSharedDeck;
  els.deckReadonlyNote.hidden = canEditSharedDeck;
  els.wordEdit.hidden = !canEditSharedDeck || !currentWord;
  if (!canEditSharedDeck) els.wordEditor.hidden = true;
  if (canEditSharedDeck) loadPetSuggestions();
  else if (els.petSuggestionsPanel) els.petSuggestionsPanel.hidden = true;
  renderCardList();
}

window.TrainerData = Object.freeze({
  exportPayload: exportSyncPayload,
  mergePayload: mergeSyncPayload,
  replaceSharedDeck,
});

window.addEventListener("trainer-deck-permission", (event) => {
  setDeckEditPermission(event.detail?.canEditDeck === true);
});
setDeckEditPermission(canEditSharedDeck);

els.answer.addEventListener("input", () => {
  if (activeDeckId !== "math" || !current) return;
  const typedDigits = els.answer.value.replace(/\D/g, "").length;
  const expectedDigits = String(current.result).length;
  if (typedDigits >= expectedDigits) checkAnswer();
});

document.addEventListener("pointerdown", () => {
  if (answered && pendingWordQuality === null) createProblem();
});

document.addEventListener("visibilitychange", () => {
  if (answered) return;
  if (document.hidden && pausedAt === null) {
    pausedAt = performance.now();
  } else if (!document.hidden && pausedAt !== null) {
    pausedDuration += performance.now() - pausedAt;
    pausedAt = null;
  }
});

els.settingsToggle.addEventListener("click", () => {
  const open = els.settings.hidden;
  els.settings.hidden = !open;
  els.settingsToggle.setAttribute("aria-expanded", String(open));
});

els.deckSelect.addEventListener("change", () => {
  commitPendingWordGrade();
  activeDeckId = els.deckSelect.value === WORD_DECK_ID ? WORD_DECK_ID : "math";
  localStorage.setItem(ACTIVE_DECK_STORAGE_KEY, activeDeckId);
  preferencesUpdatedAt = Date.now();
  localStorage.setItem(PREFERENCES_META_STORAGE_KEY, String(preferencesUpdatedAt));
  notifyLocalDataChanged();
  window.clearTimeout(nextProblemTimer);
  answered = false;
  syncDeckUi();
  createProblem();
});

els.wordDirection.addEventListener("change", () => {
  wordDirection = els.wordDirection.value;
  localStorage.setItem(WORD_DIRECTION_STORAGE_KEY, wordDirection);
  preferencesUpdatedAt = Date.now();
  localStorage.setItem(PREFERENCES_META_STORAGE_KEY, String(preferencesUpdatedAt));
  notifyLocalDataChanged();
  createWordCard();
});

els.wordAnswerMode.addEventListener("change", () => {
  wordAnswerMode = ["russian-input", "always-input", "cards"].includes(els.wordAnswerMode.value)
    ? els.wordAnswerMode.value
    : "russian-input";
  localStorage.setItem(WORD_ANSWER_MODE_STORAGE_KEY, wordAnswerMode);
  preferencesUpdatedAt = Date.now();
  localStorage.setItem(PREFERENCES_META_STORAGE_KEY, String(preferencesUpdatedAt));
  notifyLocalDataChanged();
  createWordCard();
});

els.wordEdit.addEventListener("click", () => {
  if (!currentWord || !canEditSharedDeck) return;
  els.wordEditWord.value = effectiveWord(currentWord);
  els.wordTranslations.value = effectiveTranslations(currentWord).join("\n");
  els.wordEditMarkdown.checked = usesMarkdown(currentWord);
  els.wordEditDirection.value = cardSettingOverride(currentWord, "directionOverride", CARD_DIRECTIONS);
  els.wordEditAnswerMode.value = cardSettingOverride(currentWord, "answerModeOverride", CARD_ANSWER_MODES);
  els.wordEditCoursePosition.value = coursePositionOverride(currentWord) ?? "";
  els.wordEditorReset.hidden = Boolean(currentWord.custom);
  els.wordEditor.hidden = false;
  els.wordEditWord.focus();
});

els.wordEditor.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentWord || !canEditSharedDeck) return;
  const previousWord = effectiveWord(currentWord);
  const previousBack = effectiveTranslations(currentWord).join("\n");
  const word = formatCardArrows(els.wordEditWord.value);
  const markdown = els.wordEditMarkdown.checked;
  const translations = parseCardBack(els.wordTranslations.value, markdown);
  const directionOverride = CARD_DIRECTIONS.includes(els.wordEditDirection.value) ? els.wordEditDirection.value : "inherit";
  const answerModeOverride = markdown
    ? "cards"
    : (CARD_ANSWER_MODES.includes(els.wordEditAnswerMode.value) ? els.wordEditAnswerMode.value : "inherit");
  const coursePosition = parseCoursePosition(els.wordEditCoursePosition.value);
  if (!word || !translations.length) {
    els.wordFeedback.textContent = "Заполните обе стороны карточки.";
    els.wordFeedback.className = "feedback incorrect";
    return;
  }
  const now = Date.now();
  if (currentWord.custom) {
    customWords[currentWord.id] = {
      ...currentWord,
      word,
      translations,
      directionOverride,
      answerModeOverride,
      coursePosition,
      markdown,
      frequencyRank: isSingleEnglishWord(word) ? frequencyRankForWord(word) : null,
      updatedAt: now,
    };
    saveCustomWords();
    currentWord = customWords[currentWord.id];
  } else {
    wordOverrides[currentWord.id] = {
      ...(wordOverrides[currentWord.id] || {}),
      word,
      translations,
      directionOverride,
      answerModeOverride,
      coursePosition,
      markdown,
      updatedAt: now,
    };
    saveWordOverrides();
  }
  updateAutomaticLinksFromCardText(
    currentWord.id,
    word,
    translations.join("\n"),
    previousWord,
    previousBack,
    now,
  );
  currentWordDirection = chooseCardDirection(currentWord);
  renderCurrentWordText();
  renderCurrentWordRelations();
  if (!answered) {
    const useInput = shouldTypeWordAnswer();
    updateWordInputLabel();
    els.wordInputForm.hidden = !useInput;
    els.wordReveal.hidden = useInput;
    if (useInput) {
      els.wordInput.value = "";
      startProblemTimer();
    }
  }
  renderCardList();
  els.wordEditor.hidden = true;
  els.wordFeedback.textContent = "Карточка сохранена и будет синхронизирована.";
  els.wordFeedback.className = "feedback correct";
});

els.wordEditorReset.addEventListener("click", () => {
  if (!currentWord || !canEditSharedDeck) return;
  wordOverrides[currentWord.id] = { deleted: true, word: null, translations: null, updatedAt: Date.now() };
  saveWordOverrides();
  renderCurrentWordText();
  renderCurrentWordRelations();
  renderCardList();
  els.wordEditor.hidden = true;
  els.wordFeedback.textContent = "Восстановлена исходная карточка.";
  els.wordFeedback.className = "feedback correct";
});

els.wordEditorCancel.addEventListener("click", () => {
  els.wordEditor.hidden = true;
});

els.cardForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canEditSharedDeck) return;
  updateAutomaticDependencies();
  let word = formatCardArrows(els.cardWord.value);
  const markdown = els.cardMarkdown.checked;
  const translations = parseCardBack(els.cardTranslations.value, markdown);
  const followWithDependencies = els.cardWaitDependencies.checked;
  const directionOverride = CARD_DIRECTIONS.includes(els.cardDirection.value) ? els.cardDirection.value : "inherit";
  const answerModeOverride = markdown
    ? "cards"
    : (CARD_ANSWER_MODES.includes(els.cardAnswerMode.value) ? els.cardAnswerMode.value : "inherit");
  const coursePosition = parseCoursePosition(els.cardCoursePosition.value);
  const missingDependencies = [...editingMissingDependencies];
  if (!word || !translations.length) {
    setCardFormMessage("Заполните английскую и русскую стороны.", true);
    return;
  }
  const now = Date.now();
  const cardId = els.cardEditId.value;
  const insertedFromList = !cardId
    && pendingCardInsertPosition !== null
    && coursePosition === pendingCardInsertPosition;
  let frequencyRank = frequencyRankForWord(word);
  let normalizationNotice = "";
  if (!cardId && isSingleEnglishWord(word)) {
    if (!wordFrequencyIndexReady) {
      setCardFormMessage("Индекс основных форм ещё не загрузился. Попробуйте ещё раз через несколько секунд.", true);
      return;
    }
    const analysis = analyzeCardWord(word);
    if (analysis.existing) {
      const formNotice = analysis.kind === "form" ? `«${analysis.entered}» — это форма «${analysis.lemma}». ` : "";
      setCardFormMessage(`${formNotice}Карточка «${effectiveWord(analysis.existing)}» уже есть в колоде.`, true);
      return;
    }
    if (analysis.needsConfirmation && !els.cardConfirmLemma.checked) {
      setCardFormMessage("Основная форма не найдена. Подтвердите, что введённое слово уже является основной формой.", true);
      return;
    }
    word = analysis.lemma;
    frequencyRank = analysis.frequencyRank;
    if (analysis.kind === "form") normalizationNotice = ` Форма «${analysis.entered}» сохранена как «${analysis.lemma}».`;
  }
  if (!cardId) {
    if (insertedFromList) {
      makeRoomAtCoursePosition(coursePosition, now);
    }
    const id = typeof crypto.randomUUID === "function"
      ? `custom-${crypto.randomUUID()}`
      : `custom-${now}-${Math.random().toString(36).slice(2)}`;
    customWords[id] = {
      id,
      word,
      translations,
      d: 1,
      custom: true,
      frequencyRank,
      lemmaConfirmed: isSingleEnglishWord(word),
      followWithDependencies,
      directionOverride,
      answerModeOverride,
      coursePosition,
      markdown,
      unresolvedDependencies: missingDependencies,
      createdAt: now,
      updatedAt: now,
    };
    saveCustomWords();
    persistCardLinks(id, now);
    resolveWaitingCustomCards();
    resetCardForm();
    setCardFormMessage(missingDependencies.length
      ? `Карточка добавлена. Пока не найдены связанные слова: ${missingDependencies.join(", ")}.`
      : `Карточка добавлена и появится в обучении.${normalizationNotice}`);
  } else {
    const card = findWordCard(cardId);
    if (!card) {
      setCardFormMessage("Карточка больше не существует.", true);
      return;
    }
    if (card.custom) {
      customWords[card.id] = {
        ...card,
        word,
        translations,
        frequencyRank: isSingleEnglishWord(word) ? frequencyRankForWord(word) : null,
        followWithDependencies,
        waitForDependencies: undefined,
        directionOverride,
        answerModeOverride,
        coursePosition,
        markdown,
        unresolvedDependencies: missingDependencies,
        updatedAt: now,
      };
      saveCustomWords();
    } else {
      wordOverrides[card.id] = {
        ...(wordOverrides[card.id] || {}),
        word,
        translations,
        followWithDependencies,
        waitForDependencies: undefined,
        directionOverride,
        answerModeOverride,
        coursePosition,
        markdown,
        unresolvedDependencies: missingDependencies,
        updatedAt: now,
      };
      saveWordOverrides();
    }
    persistCardLinks(card.id, now);
    if (currentWord?.id === card.id) {
      currentWord = findWordCard(card.id);
      renderCurrentWordText();
      renderCurrentWordRelations();
    }
    resetCardForm();
    setCardFormMessage("Изменения сохранены.");
  }
  if (!insertedFromList) cardListPage = 0;
  renderCardList();
});

els.cardFormCancel.addEventListener("click", resetCardForm);

els.cardLinkSearch.addEventListener("input", renderLinkSearchResults);
function scheduleAutomaticDependencyUpdate() {
  window.clearTimeout(dependencyUpdateTimer);
  dependencyUpdateTimer = window.setTimeout(() => {
    dependencyUpdateTimer = null;
    updateAutomaticDependencies();
  }, 180);
}

function updateCardWordEditors() {
  scheduleAutomaticDependencyUpdate();
  updateCardWordAnalysis();
}

els.cardWord.addEventListener("input", updateCardWordEditors);
els.cardWord.addEventListener("change", () => {
  updateAutomaticDependencies();
  updateCardWordAnalysis();
});
els.cardWord.addEventListener("focus", () => {
  updateAutomaticDependencies();
  updateCardWordAnalysis();
});
els.cardTranslations.addEventListener("input", scheduleAutomaticDependencyUpdate);
els.cardTranslations.addEventListener("change", updateAutomaticDependencies);
els.cardTranslations.addEventListener("focus", updateAutomaticDependencies);
els.cardWord.addEventListener("blur", () => {
  els.cardWord.value = formatCardArrows(els.cardWord.value);
});
els.wordEditWord.addEventListener("blur", () => {
  els.wordEditWord.value = formatCardArrows(els.wordEditWord.value);
});
els.cardConfirmLemma.addEventListener("change", () => setCardFormMessage());
els.cardMarkdown.addEventListener("change", () => {
  if (els.cardMarkdown.checked) els.cardAnswerMode.value = "cards";
});
els.wordEditMarkdown.addEventListener("change", () => {
  if (els.wordEditMarkdown.checked) els.wordEditAnswerMode.value = "cards";
});

els.cardSearch.addEventListener("input", () => {
  cardListPage = 0;
  renderCardList();
});

els.cardManager.addEventListener("toggle", () => {
  if (els.cardManager.open) {
    renderCardList();
    loadPetSuggestions();
  }
});
els.petSuggestionsRefresh?.addEventListener("click", loadPetSuggestions);

els.cardPagePrev.addEventListener("click", () => {
  cardListPage -= 1;
  renderCardList();
});

els.cardPageNext.addEventListener("click", () => {
  cardListPage += 1;
  renderCardList();
});

els.wordInput.addEventListener("input", () => checkTypedWordAnswer(false));

els.wordInputForm.addEventListener("submit", (event) => {
  event.preventDefault();
  checkTypedWordAnswer(true);
});

els.wordDontKnow.addEventListener("click", () => {
  showTypedWordResult(0, false, "Ответ открыт.");
});

els.wordNext.addEventListener("click", () => {
  commitPendingWordGrade();
  createWordCard();
});

els.wordReveal.addEventListener("click", () => {
  els.wordReveal.hidden = true;
  els.wordAnswerPanel.hidden = false;
});

els.wordGraphBack.addEventListener("pointerdown", (event) => event.stopPropagation());
els.wordGraphBack.addEventListener("click", () => {
  const previous = graphHistory.pop();
  if (!previous || previous === currentWord?.id) {
    closeGraphBrowser();
    return;
  }
  graphBrowseId = previous;
  renderGraphBrowser();
});

els.wordGraphClose.addEventListener("pointerdown", (event) => event.stopPropagation());
els.wordGraphClose.addEventListener("click", closeGraphBrowser);

els.wordGrades.forEach((button) => {
  button.addEventListener("click", () => gradeWord(Number(button.dataset.quality)));
});

[...els.operations, els.min, els.max].forEach((control) => {
  control.addEventListener("change", () => {
    saveMathPreferencesFromUi();
    createProblem();
  });
});

[
  els.srsEnabled,
  els.srsPTarget,
  els.srsLambda,
  els.srsLearningRate,
  els.srsBatchSize,
  els.srsQualityCeiling,
  els.srsK,
  els.srsTrainK,
].forEach((control) => {
  control.addEventListener("change", () => {
    saveSrsSettingsFromUi();
    createProblem();
  });
});

els.srsK.addEventListener("input", () => {
  const k = clampNumber(els.srsK.value, 0.1, 2, SRS.START_K);
  els.srsKValue.textContent = k.toFixed(3);
  renderSrsChart(k);
});

els.srsPTarget.addEventListener("input", () => renderSrsChart());

els.srsReset.addEventListener("click", () => {
  const now = Date.now();
  srsData.settings = { ...SRS.DEFAULT_SETTINGS, _updatedAt: now };
  srsData.deckModels[activeDeckId] = { ...createDeckModel(activeDeckId), _updatedAt: now };
  const deckModel = getDeckModel();
  SRS.recalibrateAll(getDeckStates(), deckModel.logK, srsData.settings, deckModel);
  saveSrsData();
  syncSrsSettingsUi();
  createProblem();
});

els.reset.addEventListener("click", () => {
  pendingWordQuality = null;
  pendingWordCorrect = false;
  stats = { correct: 0, streak: 0, total: 0, updatedAt: Date.now() };
  srsData = createDefaultSrsData();
  srsData.resetAt = Date.now();
  localStorage.removeItem("math-trainer-adaptive-v1");
  saveSrsData();
  syncSrsSettingsUi();
  renderStats();
  createProblem();
});

applyMathPreferences();
syncDeckUi();
renderStats();
renderLinkEditor();
createProblem();
void loadWordDeck();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
