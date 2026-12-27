const els = {
  settings: document.querySelector("#settings"),
  settingsToggle: document.querySelector("#settings-toggle"),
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
  srsTrainK: document.querySelector("#srs-train-k"),
  srsReset: document.querySelector("#srs-reset"),
};

const symbols = { add: "+", subtract: "−", multiply: "×", divide: "÷" };
const defaultMedianMs = { add: 8000, subtract: 8000, multiply: 10000, divide: 10000 };
const MAX_RANGE_VALUE = 1_000_000;
const MAX_BUCKET_SAMPLES = 50;
const SRS_STORAGE_KEY = "math-trainer-srs-v1";
const ACTIVE_DECK_ID = "math";

function createDeckModel() {
  return { logK: Math.log(SRS.START_K), gradSum: 0, count: 0 };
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
    settings: { ...SRS.DEFAULT_SETTINGS },
    deckModels: { [ACTIVE_DECK_ID]: createDeckModel() },
    states: {},
    cards: {},
    timing: {},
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
    settings: { ...defaults.settings, ...(saved.settings || {}) },
    deckModels: saved.deckModels || {
      [ACTIVE_DECK_ID]: { ...createDeckModel(), ...(saved.global || {}) },
    },
    states: saved.states || {},
    cards: saved.cards || {},
    timing: saved.timing || oldAdaptive?.buckets || {},
  };
  const now = Date.now();
  for (const key of Object.keys(data.states)) {
    data.states[key] = SRS.normalizeState(data.states[key], now);
  }
  return data;
}

function getActiveDeckModel() {
  if (!srsData.deckModels[ACTIVE_DECK_ID]) {
    srsData.deckModels[ACTIVE_DECK_ID] = createDeckModel();
  }
  return srsData.deckModels[ACTIVE_DECK_ID];
}

let stats = loadStored("math-trainer-stats", { correct: 0, streak: 0, total: 0 });
let srsData = loadSrsData();
let current = null;
let answered = false;
let nextProblemTimer = null;
let problemStartedAt = 0;
let pausedAt = null;
let pausedDuration = 0;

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

function createProblem() {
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

function renderStats() {
  els.correct.textContent = stats.correct;
  els.streak.textContent = stats.streak;
  els.total.textContent = stats.total;
  localStorage.setItem("math-trainer-stats", JSON.stringify(stats));
}

function saveSrsData() {
  localStorage.setItem(SRS_STORAGE_KEY, JSON.stringify(srsData));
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
  return { quality, pace };
}

function updateSrs(grade) {
  if (!srsData.settings.enabled) {
    saveSrsData();
    return;
  }
  const now = Date.now();
  const deckModel = getActiveDeckModel();
  const oldState = srsData.states[current.key] || SRS.defaultState(now);
  const { newState, sample } = SRS.applyAnswer(
    oldState,
    grade.quality,
    srsData.settings,
    deckModel.logK,
    now,
  );
  srsData.cards[current.key] = {
    left: current.left,
    right: current.right,
    operation: current.operation,
    result: current.result,
  };
  srsData.states[current.key] = newState;

  if (sample && srsData.settings.enableKTraining) {
    deckModel.gradSum += sample.grad;
    deckModel.count += 1;
    if (SRS.maybeTrainK(deckModel, srsData.states, srsData.settings)) {
      syncSrsKUi();
    }
  }
  saveSrsData();
}

function renderSrsChart(k = Number(els.srsK.value)) {
  const safeK = clampNumber(k, 0.1, 2, SRS.START_K);
  const logK = Math.log(safeK);
  const pTarget = clampNumber(els.srsPTarget.value, 0.7, 0.95, 0.75);
  const width = 640;
  const height = 220;
  const padding = 22;
  const maxN = 20;
  const points = Array.from({ length: 101 }, (_, index) => {
    const n = (index / 100) * maxN;
    return { n, strength: SRS.srsStrength(n, logK, pTarget) };
  });
  const maxStrength = SRS.srsStrength(1000, logK, pTarget);
  const x = (n) => padding + (n / maxN) * (width - padding * 2);
  const y = (strength) => height - padding - (strength / maxStrength) * (height - padding * 2);
  const path = points.map((point, index) => `${index ? "L" : "M"}${x(point.n).toFixed(2)},${y(point.strength).toFixed(2)}`).join(" ");
  els.srsChart.innerHTML = `<line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="#c9c1d9" /><path d="${path}" fill="none" stroke="#6750a4" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" /><text x="${padding}" y="${height - 5}" fill="#6b6672" font-size="12">0</text><text x="${width - padding}" y="${height - 5}" text-anchor="end" fill="#6b6672" font-size="12">20 повторений</text>`;
}

function syncSrsKUi() {
  const k = Math.exp(getActiveDeckModel().logK);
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

function saveSrsSettingsFromUi() {
  const previousPTarget = srsData.settings.pTarget;
  const deckModel = getActiveDeckModel();
  const previousLogK = deckModel.logK;
  srsData.settings = {
    enabled: els.srsEnabled.checked,
    pTarget: clampNumber(els.srsPTarget.value, 0.7, 0.95, 0.75),
    lambdaStat: clampNumber(els.srsLambda.value, 0, 0.999, 0.15),
    lrLogK: clampNumber(els.srsLearningRate.value, 0.001, 0.2, 0.05),
    batchSize: Math.round(clampNumber(els.srsBatchSize.value, 5, 100, 20)),
    enableKTraining: els.srsTrainK.checked,
    qCeil100: clampNumber(els.srsQualityCeiling.value, 0.5, 0.99, 0.875),
  };
  const k = clampNumber(els.srsK.value, 0.1, 2, SRS.START_K);
  deckModel.logK = Math.log(k);
  if (deckModel.logK !== previousLogK) {
    deckModel.gradSum = 0;
    deckModel.count = 0;
  }
  if (previousPTarget !== srsData.settings.pTarget || previousLogK !== deckModel.logK) {
    SRS.recalibrateAll(srsData.states, deckModel.logK, srsData.settings);
  }
  saveSrsData();
  syncSrsSettingsUi();
}

els.answer.addEventListener("input", () => {
  const typedDigits = els.answer.value.replace(/\D/g, "").length;
  const expectedDigits = String(current.result).length;
  if (typedDigits >= expectedDigits) checkAnswer();
});

document.addEventListener("pointerdown", () => {
  if (answered) createProblem();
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

[...els.operations, els.min, els.max].forEach((control) => {
  control.addEventListener("change", createProblem);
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
  srsData.settings = { ...SRS.DEFAULT_SETTINGS };
  srsData.deckModels[ACTIVE_DECK_ID] = createDeckModel();
  SRS.recalibrateAll(srsData.states, getActiveDeckModel().logK, srsData.settings);
  saveSrsData();
  syncSrsSettingsUi();
  createProblem();
});

els.reset.addEventListener("click", () => {
  stats = { correct: 0, streak: 0, total: 0 };
  srsData = createDefaultSrsData();
  localStorage.removeItem("math-trainer-adaptive-v1");
  saveSrsData();
  syncSrsSettingsUi();
  renderStats();
  createProblem();
});

syncSrsSettingsUi();
renderStats();
createProblem();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
