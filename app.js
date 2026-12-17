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

const symbols = { add: "+", multiply: "×", divide: "÷" };
const MAX_RANGE_VALUE = 1_000_000;
const saved = JSON.parse(localStorage.getItem("math-trainer-stats") || "null");
let stats = saved || { correct: 0, streak: 0, total: 0 };
let current = null;
let answered = false;
let nextProblemTimer = null;

const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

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

function createProblem() {
  window.clearTimeout(nextProblemTimer);
  nextProblemTimer = null;
  const { min, max } = getRange();
  const operations = getOperations();
  const operation = operations[randomInt(0, operations.length - 1)];
  let left;
  let right;
  let result;

  if (operation === "divide") {
    right = randomInt(Math.max(2, min), max);
    result = randomInt(min, max);
    left = right * result;
  } else {
    left = randomInt(min, max);
    right = randomInt(min, max);
    result = operation === "add" ? left + right : left * right;
  }

  current = { left, right, operation, result };
  answered = false;
  els.problem.textContent = `${left} ${symbols[operation]} ${right}`;
  els.answer.value = "";
  els.answer.disabled = false;
  els.feedback.textContent = "\u00a0";
  els.feedback.className = "feedback";
  els.answer.focus();
}

function renderStats() {
  els.correct.textContent = stats.correct;
  els.streak.textContent = stats.streak;
  els.total.textContent = stats.total;
  localStorage.setItem("math-trainer-stats", JSON.stringify(stats));
}

function checkAnswer() {
  if (answered) return;
  const value = Number(els.answer.value);
  if (!Number.isFinite(value)) return;

  answered = true;
  stats.total += 1;
  if (value === current.result) {
    stats.correct += 1;
    stats.streak += 1;
    els.feedback.textContent = "Верно! Отличная работа.";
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
  renderStats();
});

renderStats();
createProblem();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}
