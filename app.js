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
};

const symbols = { add: "+", subtract: "−", multiply: "×", divide: "÷" };
const defaultMedianMs = { add: 8000, subtract: 8000, multiply: 10000, divide: 10000 };
const MAX_RANGE_VALUE = 1_000_000;
const MAX_BUCKET_SAMPLES = 50;

function loadStored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

let stats = loadStored("math-trainer-stats", { correct: 0, streak: 0, total: 0 });
let adaptive = loadStored("math-trainer-adaptive-v1", {
  completedQuestions: 0,
  buckets: {},
  problems: {},
});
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

function getReviewProblem(range, operations) {
  const candidates = Object.values(adaptive.problems)
    .filter((problem) => problem.dueAt <= adaptive.completedQuestions)
    .filter((problem) => operations.includes(problem.operation))
    .filter((problem) => problemFitsRange(problem, range))
    .filter((problem) => problemKey(problem) !== current?.key)
    .sort((a, b) => a.dueAt - b.dueAt || b.difficulty - a.difficulty);
  return candidates[0] || null;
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
  const review = getReviewProblem(range, operations);
  current = review ? { ...review } : generateProblem(range, operations);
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

function saveAdaptiveState() {
  localStorage.setItem("math-trainer-adaptive-v1", JSON.stringify(adaptive));
}

function updateAdaptiveState(isCorrect, responseTime) {
  adaptive.completedQuestions += 1;
  const group = bucketKey(current);
  const samples = adaptive.buckets[group] || [];
  const baseline = samples.length >= 5 ? median(samples) : defaultMedianMs[current.operation];
  const isSlow = isCorrect && responseTime > baseline * 1.5;
  const existing = adaptive.problems[current.key];

  if (!isCorrect || isSlow) {
    const difficultyIncrease = isCorrect ? 1 : 3;
    adaptive.problems[current.key] = {
      left: current.left,
      right: current.right,
      operation: current.operation,
      result: current.result,
      difficulty: Math.min(12, (existing?.difficulty || 0) + difficultyIncrease),
      dueAt: adaptive.completedQuestions + (isCorrect ? 6 : 3),
    };
  } else if (existing) {
    const difficulty = Math.max(0, existing.difficulty - 1);
    if (difficulty === 0) {
      delete adaptive.problems[current.key];
    } else {
      adaptive.problems[current.key] = {
        ...existing,
        difficulty,
        dueAt: adaptive.completedQuestions + randomInt(15, 30),
      };
    }
  }

  if (isCorrect) {
    adaptive.buckets[group] = [...samples, Math.round(responseTime)].slice(-MAX_BUCKET_SAMPLES);
  }
  saveAdaptiveState();
  return isSlow;
}

function checkAnswer() {
  if (answered) return;
  const value = Number(els.answer.value);
  if (!Number.isFinite(value)) return;

  answered = true;
  const isCorrect = value === current.result;
  const isSlow = updateAdaptiveState(isCorrect, getResponseTime());
  stats.total += 1;

  if (isCorrect) {
    stats.correct += 1;
    stats.streak += 1;
    els.feedback.textContent = isSlow ? "Верно! Этот пример ещё потренируем." : "Верно! Отличная работа.";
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

els.reset.addEventListener("click", () => {
  stats = { correct: 0, streak: 0, total: 0 };
  adaptive = { completedQuestions: 0, buckets: {}, problems: {} };
  saveAdaptiveState();
  renderStats();
});

renderStats();
createProblem();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
