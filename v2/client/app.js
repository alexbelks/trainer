const addButton = document.querySelector("#add-deck-button");
const emptyAddButton = document.querySelector("#empty-add-button");
const backdrop = document.querySelector("#modal-backdrop");
const closeButton = document.querySelector("#close-modal-button");
const cancelButton = document.querySelector("#cancel-button");
const form = document.querySelector("#deck-form");
const contextMenu = document.querySelector("#context-menu");
const cardContextMenu = document.querySelector("#card-context-menu");
const toast = document.querySelector("#toast");
const deckList = document.querySelector("#deck-list");
const proposalPanel = document.querySelector("#proposal-panel");
const proposalList = document.querySelector("#proposal-list");
const refreshProposalsButton = document.querySelector("#refresh-proposals");
const settingsBackdrop = document.querySelector("#settings-backdrop");
const closeSettingsButton = document.querySelector("#close-settings-button");
const cancelSettingsButton = document.querySelector("#cancel-settings-button");
const settingsForm = document.querySelector("#settings-form");
const settingsDeckName = document.querySelector("#settings-deck-name");
const settingsChart = document.querySelector("#settings-chart");
const settingsIntervals = document.querySelector("#settings-intervals");
const cardWorkspace = document.querySelector("#card-workspace");
const cardList = document.querySelector("#card-list");
const workspaceTitle = document.querySelector("#workspace-title");
const backToDecks = document.querySelector("#back-to-decks");
const studyWorkspace = document.querySelector("#study-workspace");
const studyCard = document.querySelector("#study-card");
const studyTitle = document.querySelector("#study-title");
const backFromStudy = document.querySelector("#back-from-study");
let contextDeck = null;
let settingsDeckSlug = null;
let currentDeckSlug = null;
let currentDeckName = null;
let activeInsertIndex = null;
let contextCardId = null;
let studyCards = [];
let studyStates = {};
let studyRevealed = false;
let studyDirection = "front";
let studyAnswerStartedAt = 0;
let studyAnswerSubmitting = false;
let studyAnswerFeedback = "";
let studyPendingQuality = null;
let studyGradeInProgress = false;
let studySession = 0;
let studyAudioKey = "";
let studyAudioRequest = 0;
let activeStudyAudio = null;
let studySettings = null;
let visibleCards = [];
let cardsHasMore = false;
let cardsLoading = false;
const pendingPastedImages = new WeakMap();

const DEFAULT_DECK_SETTINGS = Object.freeze({
  showFirst: "random",
  answerMode: "front-for-back",
  srsEnabled: true,
  pTarget: 0.75,
  lambdaStat: 0.15,
  lrLogK: 0.05,
  batchSize: 20,
  qCeil100: 0.875,
  k: 0.895928,
  shiftC: -Math.log(118687.789) / 0.895928,
  enableKTraining: true,
  speechRate: 1,
});
const K_MIN = 0.1;
const K_MAX = 2;
const C_SLIDER_MIN = 0;
const C_SLIDER_MAX = 20;
studySettings = DEFAULT_DECK_SETTINGS;

function normalizedLog(value, min, max) {
  return (Math.log(Math.max(min, Math.min(max, value))) - Math.log(min)) / (Math.log(max) - Math.log(min));
}

function valueFromNormalizedLog(value, min, max) {
  return Math.exp(Math.log(min) + Math.max(0, Math.min(1, value)) * (Math.log(max) - Math.log(min)));
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js?v=66").catch(() => {}));
}

function showModal() {
  backdrop.hidden = false;
  document.querySelector("#deck-name").focus();
}

function hideModal() {
  backdrop.hidden = true;
  form.reset();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.setTimeout(() => toast.classList.remove("visible"), 2200);
}

function formatInterval(days) {
  if (days < 1 / 24 / 60) {
    const seconds = Math.max(0, days * 24 * 60 * 60);
    return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} с`;
  }
  if (days < 1 / 24) return `${Math.round(days * 24 * 60)} мин`;
  if (days < 1) return `${Math.round(days * 24)} ч`;
  if (days < 30) return `${Math.round(days)} дн`;
  return `${(days / 30).toFixed(1)} мес`;
}

function dueTimeMs(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric)) return numeric < 1e12 ? numeric * 1000 : numeric;
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function predictedStudyProbability(state, settings, now = Date.now()) {
  if (!state || !Number(state.n)) return 1;
  const logK = Math.log(Math.max(0.1, settings.k));
  const strength = SRS.srsStrength(Number(state.n), logK, settings.pTarget, settings.shiftC);
  const halfLife = strength / Math.max(1e-6, Number(state.d) || 1);
  const last = dueTimeMs(state.last);
  const elapsedDays = Number.isFinite(last)
    ? Math.max(0, (now - last) / (24 * 60 * 60 * 1000))
    : 0;
  return SRS.probabilityFromHalfLife(elapsedDays, halfLife);
}

function compareStudyStates(left, right, settings, now) {
  const probabilityDelta = predictedStudyProbability(left[1], settings, now)
    - predictedStudyProbability(right[1], settings, now);
  if (Math.abs(probabilityDelta) > 1e-12) return probabilityDelta;
  return dueTimeMs(left[1]?.due) - dueTimeMs(right[1]?.due);
}

function settingsFromForm() {
  const data = new FormData(settingsForm);
  const kNormalized = Number(data.get("k"));
  const k = valueFromNormalizedLog(Number.isFinite(kNormalized) ? kNormalized : normalizedLog(DEFAULT_DECK_SETTINGS.k, K_MIN, K_MAX), K_MIN, K_MAX);
  const shiftSlider = Number(data.get("shiftC"));
  const shiftC = -(Number.isFinite(shiftSlider) ? shiftSlider : -DEFAULT_DECK_SETTINGS.shiftC);
  return {
    showFirst: String(data.get("showFirst") || DEFAULT_DECK_SETTINGS.showFirst),
    answerMode: String(data.get("answerMode") || DEFAULT_DECK_SETTINGS.answerMode),
    srsEnabled: data.get("srsEnabled") === "on",
    pTarget: Number(data.get("pTarget")) || DEFAULT_DECK_SETTINGS.pTarget,
    lambdaStat: Number(data.get("lambdaStat")) || DEFAULT_DECK_SETTINGS.lambdaStat,
    lrLogK: Number(data.get("lrLogK")) || DEFAULT_DECK_SETTINGS.lrLogK,
    batchSize: Number(data.get("batchSize")) || DEFAULT_DECK_SETTINGS.batchSize,
    qCeil100: Number(data.get("qCeil100")) || DEFAULT_DECK_SETTINGS.qCeil100,
    k,
    shiftC,
    enableKTraining: data.get("enableKTraining") === "on",
    speechRate: Math.max(0.5, Math.min(2, Number(data.get("speechRate")) || DEFAULT_DECK_SETTINGS.speechRate)),
  };
}

function fillSettingsForm(settings) {
  const value = { ...DEFAULT_DECK_SETTINGS, ...(settings || {}) };
  for (const [name, field] of Object.entries({
    showFirst: "#settings-show-first", answerMode: "#settings-answer-mode",
    pTarget: "#settings-p-target", lambdaStat: "#settings-lambda", lrLogK: "#settings-lr",
    batchSize: "#settings-batch", qCeil100: "#settings-q-ceil",
  })) document.querySelector(field).value = value[name];
  document.querySelector("#settings-speech-rate").value = value.speechRate;
  document.querySelector("#settings-speech-rate-value").textContent = `${Number(value.speechRate).toFixed(2)}×`;
  const kSlider = normalizedLog(value.k, K_MIN, K_MAX);
  document.querySelector("#settings-k").value = kSlider;
  document.querySelector("#settings-c").value = Math.max(C_SLIDER_MIN, Math.min(C_SLIDER_MAX, -Number(value.shiftC)));
  document.querySelector("#settings-srs-enabled").checked = Boolean(value.srsEnabled);
  document.querySelector("#settings-train-k").checked = Boolean(value.enableKTraining);
  document.querySelector("#settings-k-value").textContent = Number(value.k).toFixed(3);
  document.querySelector("#settings-c-value").textContent = (-Number(value.shiftC)).toFixed(2);
}

function renderSrsChart() {
  if (!window.SRS) return;
  const settings = settingsFromForm();
  document.querySelector("#settings-speech-rate-value").textContent = `${settings.speechRate.toFixed(2)}×`;
  document.querySelector("#settings-k-value").textContent = settings.k.toFixed(3);
  document.querySelector("#settings-c-value").textContent = (-settings.shiftC).toFixed(2);
  const logK = Math.log(Math.max(0.1, settings.k));
  const values = Array.from({ length: 20 }, (_, index) => SRS.intervalDaysForRepetition(index + 1, 1, logK, settings.pTarget, {
    shiftC: settings.shiftC,
  }));
  const width = 640;
  const height = 220;
  const padding = 28;
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1)) * (width - padding * 2);
    const y = height - padding - (value / max) * (height - padding * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  settingsChart.innerHTML = `<line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="#c9c1d9"/><polyline points="${points}" fill="none" stroke="#6750a4" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
  settingsIntervals.innerHTML = values.map((value, index) => `<div class="srs-interval"><span>${index + 1}-е</span><strong>${formatInterval(value)}</strong></div>`).join("");
}

async function openSettings(slug) {
  settingsDeckSlug = slug;
  settingsDeckName.textContent = `Колода: ${slug}`;
  let settings = {};
  try {
    const path = `/trainer/decks/${slug}/deck.json`;
    const response = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`);
    if (response.ok) settings = (await response.json()).settings || {};
  } catch {
    settings = {};
  }
  fillSettingsForm(settings);
  renderSrsChart();
  settingsBackdrop.hidden = false;
}

function closeSettings() {
  settingsBackdrop.hidden = true;
  settingsDeckSlug = null;
}

async function saveSettings(event) {
  event.preventDefault();
  if (!settingsDeckSlug) return;
  const button = settingsForm.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const path = `/trainer/decks/${settingsDeckSlug}/deck.json`;
    const existingResponse = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`);
    const existing = existingResponse.ok ? await existingResponse.json() : {};
    const response = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: existing.name || settingsDeckSlug,
        description: existing.description || "",
        settings: settingsFromForm(),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Не удалось сохранить настройки");
    closeSettings();
    showToast("Настройки сохранены.");
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

const CYRILLIC = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h",
  ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function makeSlug(value) {
  const transliterated = [...value.toLowerCase()]
    .map((character) => CYRILLIC[character] ?? character)
    .join("");
  return transliterated
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "deck";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  }[character]));
}

function renderMarkdown(value) {
  let source = String(value ?? "");
  const placeholders = [];
  const addPlaceholder = (html) => {
    const token = `TRAINERBLOCKTOKEN${placeholders.length}END`;
    placeholders.push({ token, html });
    return token;
  };
  source = source.replace(/!\[([^\]]*)\]\(([^\s)]+)(?:\s+"([^"]*)")?\)/g, (match, alt, url, title) => {
    if (!/^(https?:\/\/|\/|\.\/)/i.test(url)) return match;
    const titleAttribute = title ? ` title="${escapeHtml(title)}"` : "";
    return addPlaceholder(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy"${titleAttribute}>`);
  });
  source = source.replace(/\$\$([\s\S]+?)\$\$/g, (match, expression) => {
    if (!window.katex) return addPlaceholder(`<code class="formula-fallback">${escapeHtml(expression.trim())}</code>`);
    return addPlaceholder(`<div class="math-display">${window.katex.renderToString(expression.trim(), { displayMode: true, throwOnError: false })}</div>`);
  });
  source = source.replace(/\$([^$\n]+?)\$/g, (match, expression) => {
    if (!window.katex) return addPlaceholder(`<code class="formula-fallback">${escapeHtml(expression.trim())}</code>`);
    return addPlaceholder(window.katex.renderToString(expression.trim(), { throwOnError: false }));
  });
  const escaped = escapeHtml(source);
  const lines = escaped.split("\n");
  let html = "";
  let inList = false;
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const listMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (listMatch) {
      if (!inList) { html += "<ul>"; inList = true; }
      html += `<li>${listMatch[1]}</li>`;
      continue;
    }
    if (inList) { html += "</ul>"; inList = false; }
    if (!line.trim()) continue;
    const heading = line.match(/^\s*(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      html += `<h${level}>${heading[2]}</h${level}>`;
    } else {
      html += `<p>${line}</p>`;
    }
  }
  if (inList) html += "</ul>";
  html = html
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[^_])_([^_]+)_/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  for (const { token, html: block } of placeholders) html = html.replaceAll(token, block);
  return html;
}

function renderDecks(decks) {
  if (!decks.length) {
    deckList.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">＋</div>
        <h2>Колоды пока не добавлены</h2>
        <p>Создайте первую колоду, чтобы начать.</p>
        <button class="secondary-button" id="empty-add-button" type="button">Создать колоду</button>
      </div>`;
    document.querySelector("#empty-add-button").addEventListener("click", showModal);
    return;
  }
  deckList.innerHTML = decks.map((deck) => `
    <article class="deck-card" data-deck="${deck.slug}">
      <button class="menu-trigger" type="button" aria-label="Действия с колодой">⋮</button>
      <h2>${escapeHtml(deck.name)}</h2>
      <p>${escapeHtml(deck.description || `Подписка ${deck.subscriptionName}`)}</p>
    </article>`).join("");
}

function cardPath(slug, id) {
  return `/trainer/decks/${slug}/cards/${id}.json`;
}

async function mapWithConcurrency(items, worker, limit = 8) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function loadCards(slug) {
  const response = await fetch(`/api/v2/subscriptions/${encodeURIComponent(`trainer:${slug}`)}/manifest`);
  if (!response.ok) throw new Error("Не удалось загрузить список карточек");
  const manifest = await response.json();
  const paths = (manifest.files || [])
    .map((file) => file.path)
    .filter((path) => path && path.startsWith(`/trainer/decks/${slug}/cards/`) && path.endsWith(".json"));
  const cards = await mapWithConcurrency(paths, async (path) => {
    const result = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`);
    if (!result.ok) return null;
    const card = await result.json();
    return { ...card, id: card.id || path.split("/").pop().replace(/\.json$/, ""), path };
  }, 8);
  return cards.filter(Boolean).sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
}

async function loadCardsPage(slug, offset = 0, limit = 50) {
  const response = await fetch(`/api/v2/decks/${encodeURIComponent(slug)}/cards?offset=${offset}&limit=${limit}`);
  if (!response.ok) throw new Error("Не удалось загрузить страницу карточек");
  return response.json();
}

function cardFormTemplate(index) {
  return `
    <form class="inline-card-form" data-card-form data-index="${index}">
      <h3>Новая карточка</h3>
      <label>Лицевая сторона<textarea name="front" required placeholder="Вопрос, слово или заголовок"></textarea></label>
      <label>Обратная сторона<textarea name="back" required placeholder="Перевод, ответ или теория"></textarea></label>
      <div class="settings-grid">
        <label>Показывать сначала<select name="showFirst">
          <option value="deck" selected>Как в колоде</option><option value="random">Оба варианта случайно</option><option value="front">Лицевую сторону</option><option value="back">Обратную сторону</option>
        </select></label>
        <label>Способ ответа<select name="answerMode">
          <option value="deck" selected>Как в колоде</option><option value="front-for-back">Вводить при показе лицевой стороны</option><option value="back-for-front">Вводить при показе обратной стороны</option><option value="both">Вводить в обоих направлениях</option><option value="none">Не вводить ответ</option>
        </select></label>
      </div>
      <label class="toggle-row"><input name="srsEnabled" type="checkbox" checked> Использовать интервальные повторения</label>
      <label class="toggle-row"><input name="speakFront" type="checkbox"> Озвучивать лицевую сторону</label>
      <label class="toggle-row"><input name="speakBack" type="checkbox"> Озвучивать обратную сторону</label>
      <div class="form-actions"><button class="secondary-button" type="button" data-cancel-card>Отмена</button><button class="primary-button" type="submit">Создать карточку</button></div>
    </form>`;
}

function renderCards(cards, pageMeta = null) {
  if (!pageMeta) {
    visibleCards = cards;
    cardsHasMore = false;
  }
  const parts = [];
  if (activeInsertIndex === null) parts.push(`<button class="insert-card insert-card-top" type="button" data-insert-card="0" aria-label="Добавить карточку перед первой">＋</button>`);
  if (!cards.length && activeInsertIndex === null) {
    parts.push(`<div class="card-empty">В этой колоде пока нет карточек. Нажмите на плюс выше, чтобы добавить первую.</div>`);
  } else {
    for (let index = 0; index <= cards.length; index += 1) {
      if (activeInsertIndex === index) parts.push(cardFormTemplate(index));
      if (index === cards.length) break;
      const card = cards[index];
      parts.push(`<article class="card-item" data-card-id="${escapeHtml(card.id)}"><button class="card-menu-trigger" type="button" aria-label="Действия карточки">⋮</button>
        <div class="card-face" data-toggle-card><div class="card-face-label">Лицевая сторона</div><p class="card-face-text">${escapeHtml(card.front || "")}</p></div>
        <div class="card-back" hidden><div class="card-face-label">Обратная сторона</div><div class="card-face-text markdown-body">${renderMarkdown(card.back || "")}</div>
          <details class="card-settings"><summary>Настройки карточки</summary><p>Сначала: ${escapeHtml(card.showFirst || "настройки колоды")}; ответ: ${escapeHtml(card.answerMode || "настройки колоды")}</p></details>
        </div></article>`);
      parts.push(`<button class="insert-card" type="button" data-insert-card="${index + 1}" aria-label="Добавить карточку между карточками">＋</button>`);
    }
  }
  if (pageMeta?.hasMore) {
    parts.push(`<button class="load-more-cards" type="button" data-load-more-cards>Загрузить ещё карточки</button>`);
  }
  cardList.innerHTML = parts.join("");
  attachAudioButtons();
}

function attachAudioButtons() {
  cardList.querySelectorAll(".card-item").forEach((item) => {
    ["front", "back"].forEach((side) => {
      const container = side === "front" ? item.querySelector(".card-face") : item.querySelector(".card-back");
      if (!container || container.querySelector(`[data-card-audio=\"${side}\"]`)) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "audio-button";
      button.dataset.cardAudio = side;
      button.textContent = "🔊";
      button.title = "Озвучить";
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        playCardAudio(item.dataset.cardId, side, button).catch((error) => showToast(error.message));
      });
      container.querySelector(".card-face-label")?.append(button);
    });
  });
}

async function playCardAudio(cardId, side, button) {
  const card = await getCardForAction(cardId);
  if (!card) throw new Error("Карточка не найдена");
  button.disabled = true;
  try {
    const audioField = side === "front" ? "audioFront" : "audioBack";
    const sourceHashField = `${audioField}SourceHash`;
    let audioPath = card[audioField];
    if (true) {
      const response = await fetch(`/api/v2/decks/${encodeURIComponent(currentDeckSlug)}/cards/${encodeURIComponent(cardId)}/audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ side }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Не удалось создать озвучку");
      audioPath = result.audioPath;
      visibleCards = visibleCards.map((item) => item.id === cardId ? { ...item, [audioField]: audioPath, [sourceHashField]: result.card?.[sourceHashField] } : item);
    }
    await new Audio(`/api/v2/files?path=${encodeURIComponent(audioPath)}`).play();
  } finally {
    button.disabled = false;
  }
}

function cardEditTemplate(card) {
  return `<form class="inline-card-form" data-card-edit-form data-card-id="${escapeHtml(card.id)}">
    <h3>Изменить карточку</h3>
    <label>Лицевая сторона<textarea name="front" required>${escapeHtml(card.front || "")}</textarea></label>
    <label>Обратная сторона<textarea name="back" required>${escapeHtml(card.back || "")}</textarea></label>
    <div class="settings-grid">
      <label>Показывать сначала<select name="showFirst">
        <option value="deck" ${!card.showFirst || card.showFirst === "deck" ? "selected" : ""}>Как в колоде</option><option value="random" ${card.showFirst === "random" ? "selected" : ""}>Оба варианта случайно</option><option value="front" ${card.showFirst === "front" ? "selected" : ""}>Лицевую сторону</option><option value="back" ${card.showFirst === "back" ? "selected" : ""}>Обратную сторону</option>
      </select></label>
      <label>Способ ответа<select name="answerMode">
        <option value="deck" ${!card.answerMode || card.answerMode === "deck" ? "selected" : ""}>Как в колоде</option><option value="front-for-back" ${card.answerMode === "front-for-back" ? "selected" : ""}>Вводить при показе лицевой стороны</option><option value="back-for-front" ${card.answerMode === "back-for-front" ? "selected" : ""}>Вводить при показе обратной стороны</option><option value="both" ${card.answerMode === "both" ? "selected" : ""}>Вводить в обоих направлениях</option><option value="none" ${card.answerMode === "none" ? "selected" : ""}>Не вводить ответ</option>
      </select></label>
    </div>
    <label class="toggle-row"><input name="srsEnabled" type="checkbox" ${card.srsEnabled !== false ? "checked" : ""}> Использовать интервальные повторения</label>
    <label class="toggle-row"><input name="speakFront" type="checkbox" ${card.speakFront === true ? "checked" : ""}> Озвучивать лицевую сторону</label>
    <label class="toggle-row"><input name="speakBack" type="checkbox" ${card.speakBack === true ? "checked" : ""}> Озвучивать обратную сторону</label>
    <div class="form-actions"><button class="secondary-button" type="button" data-cancel-card-edit>Отмена</button><button class="primary-button" type="submit">Сохранить</button></div>
  </form>`;
}

function midpointPosition(cards, insertIndex) {
  if (!cards.length) return 0;
  if (insertIndex <= 0) return (Number(cards[0].position) || 0) - 1;
  if (insertIndex >= cards.length) return (Number(cards[cards.length - 1].position) || 0) + 1;
  const previous = Number(cards[insertIndex - 1].position);
  const next = Number(cards[insertIndex].position);
  if (!Number.isFinite(previous) || !Number.isFinite(next)) return null;
  const middle = previous + (next - previous) / 2;
  if (!Number.isFinite(middle) || middle === previous || middle === next) return null;
  return middle;
}

async function normalizeCardPositions(cards) {
  await mapWithConcurrency(cards, (item, index) => {
    const { path, ...payload } = item;
    return fetch(`/api/v2/files?path=${encodeURIComponent(path)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, position: index }),
    });
  }, 8);
  return cards.map((item, index) => ({ ...item, position: index }));
}

async function openCardWorkspace(slug, name) {
  currentDeckSlug = slug;
  currentDeckName = name || slug;
  activeInsertIndex = null;
  workspaceTitle.textContent = currentDeckName;
  deckList.hidden = true;
  document.querySelector(".topbar").hidden = true;
  cardWorkspace.hidden = false;
  cardList.innerHTML = `<div class="card-empty">Загрузка карточек…</div>`;
  try {
    const page = await loadCardsPage(slug);
    visibleCards = page.cards || [];
    cardsHasMore = Boolean(page.hasMore);
    renderCards(visibleCards, { hasMore: cardsHasMore });
  } catch (error) {
    cardList.innerHTML = `<div class="card-empty">${escapeHtml(error.message)}</div>`;
  }
}

function closeCardWorkspace() {
  currentDeckSlug = null;
  activeInsertIndex = null;
  cardWorkspace.hidden = true;
  deckList.hidden = false;
  document.querySelector(".topbar").hidden = false;
}

async function loadDeckSettingsForStudy(slug) {
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(`/trainer/decks/${slug}/deck.json`)}`);
  if (!response.ok) return { ...DEFAULT_DECK_SETTINGS };
  const deck = await response.json();
  return { ...DEFAULT_DECK_SETTINGS, ...(deck.settings || {}) };
}

function studyStatePath(slug) {
  return `/trainer/decks/${slug}/study-state.json`;
}

async function loadRemoteStudyState(slug) {
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(studyStatePath(slug))}`, { cache: "no-store" });
  const conditional = response.headers.get("X-Trainer-Conditional-Write") === "1";
  if (response.status === 404) return { cardStates: {}, etag: null, conditional };
  if (!response.ok) throw new Error(`Не удалось загрузить статистику (HTTP ${response.status})`);
  const value = await response.json();
  if (!value || !value.cardStates || typeof value.cardStates !== "object" || Array.isArray(value.cardStates)) {
    throw new Error("Файл статистики повреждён");
  }
  const etag = response.headers.get("ETag");
  if (!etag) throw new Error("Сервер не вернул версию файла статистики");
  return { cardStates: value.cardStates, etag, conditional };
}

function mergeStudyStates(localStates, remoteStates) {
  const merged = { ...remoteStates };
  for (const [id, local] of Object.entries(localStates || {})) {
    const remote = merged[id];
    const localLast = Number(local?.last) || 0;
    const remoteLast = Number(remote?.last) || 0;
    if (!remote || localLast >= remoteLast) merged[id] = local;
  }
  return merged;
}

async function saveRemoteStudyState(slug, cardStates) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const remote = await loadRemoteStudyState(slug);
    if (!remote.conditional) throw new Error("Сервер необходимо обновить для сохранения статистики");
    const local = await TrainerSyncState.get(slug);
    const merged = mergeStudyStates(mergeStudyStates(local.cardStates || {}, remote.cardStates), cardStates);
    if (JSON.stringify(merged) === JSON.stringify(remote.cardStates)) {
      await TrainerSyncState.set(slug, { cardStates: merged });
      return merged;
    }
    const headers = { "Content-Type": "application/json" };
    if (remote.etag) headers["If-Match"] = remote.etag;
    else headers["If-None-Match"] = "*";
    const response = await fetch(`/api/v2/files?path=${encodeURIComponent(studyStatePath(slug))}`, {
      method: "PUT", headers, body: JSON.stringify({ cardStates: merged, updatedAt: Date.now() }),
    });
    if (response.status === 412) continue;
    if (!response.ok) throw new Error(`Не удалось сохранить статистику (HTTP ${response.status})`);
    await TrainerSyncState.set(slug, { cardStates: merged });
    return merged;
  }
  throw new Error("Статистика изменяется на другом устройстве; повторите синхронизацию");
}

function buildStudyQueue(cards, states) {
  const now = Date.now();
  const due = cards.filter((card) => states[card.id]?.due <= now)
    .sort((a, b) => states[a.id].due - states[b.id].due);
  const fresh = cards.filter((card) => !states[card.id])
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  const future = cards.filter((card) => states[card.id] && states[card.id].due > now)
    .sort((a, b) => states[a.id].due - states[b.id].due);
  return [...due, ...fresh, ...future];
}

function stopStudyAudio() {
  studyAudioRequest += 1;
  const audio = activeStudyAudio;
  activeStudyAudio = null;
  if (audio && !audio.paused) audio.pause();
}

async function playStudyAudio(card, side) {
  stopStudyAudio();
  const requestId = studyAudioRequest;
  const session = studySession;
  const audioField = side === "front" ? "audioFront" : "audioBack";
  const sourceHashField = `${audioField}SourceHash`;
  let audioPath = card[audioField];
  if (true) {
    const response = await fetch(`/api/v2/decks/${encodeURIComponent(currentDeckSlug)}/cards/${encodeURIComponent(card.id)}/audio`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ side }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Не удалось создать озвучку");
    audioPath = result.audioPath;
    Object.assign(card, { [audioField]: audioPath, [sourceHashField]: result.card?.[sourceHashField] });
  }
  if (session !== studySession || requestId !== studyAudioRequest || studyCards[0]?.id !== card.id) return false;
  const audio = new Audio(`/api/v2/files?path=${encodeURIComponent(audioPath)}`);
  activeStudyAudio = audio;
  audio.addEventListener("ended", () => { if (activeStudyAudio === audio) activeStudyAudio = null; }, { once: true });
  try { await audio.play(); } catch (error) {
    if (activeStudyAudio === audio) activeStudyAudio = null;
    throw error;
  }
  return true;
}

function maybePlayStudyAudio(card, side) {
  if (!card) return;
  const enabled = side === "front" ? card.speakFront === true : card.speakBack === true;
  if (!enabled) return;
  const key = `${card.id}:${side}`;
  if (studyAudioKey === key) return;
  studyAudioKey = key;
  playStudyAudio(card, side).catch(() => {});
}

async function refreshStudyQueue() {
  const now = Date.now();
  const settings = studySettings || DEFAULT_DECK_SETTINGS;
  const dueIds = Object.entries(studyStates)
    .filter(([, state]) => dueTimeMs(state?.due) <= now)
    .sort((left, right) => compareStudyStates(left, right, settings, now))
    .map(([id]) => id);
  const response = await fetch(`/api/v2/decks/${encodeURIComponent(currentDeckSlug)}/study-cards`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dueIds, knownIds: Object.keys(studyStates), freshLimit: studyCards.length ? 1 : 50 }),
  });
  if (!response.ok) return;
  const result = await response.json().catch(() => ({}));
  const incoming = [...new Map((result.cards || []).map((card) => [card.id, card])).values()];
  const dueSet = new Set(dueIds);
  const dueCards = incoming
    .filter((card) => dueSet.has(card.id))
    .sort((left, right) => compareStudyStates(
      [left.id, studyStates[left.id]],
      [right.id, studyStates[right.id]],
      settings,
      now,
    ));
  const remaining = studyCards.filter((card) => !dueSet.has(card.id));
  const fresh = incoming.filter((card) => !dueSet.has(card.id) && !remaining.some((item) => item.id === card.id));
  studyCards = [...dueCards, ...remaining, ...fresh];
}

function renderStudyCard() {
  const card = studyCards[0];
  if (!card) {
    studyCard.innerHTML = `<div class="study-empty">На сегодня карточек нет.</div>`;
    return;
  }
  const debugNow = Date.now();
  const debugSettings = studySettings || DEFAULT_DECK_SETTINGS;
  const debugState = studyStates[card.id] || SRS.defaultState(debugNow);
  const debugProbability = predictedStudyProbability(debugState, debugSettings, debugNow);
  const answerMode = effectiveStudyAnswerMode(card);
  const promptSide = studyDirection === "back" ? "back" : "front";
  const answerSide = promptSide === "front" ? "back" : "front";
  const promptText = card[promptSide] || "";
  const answerText = card[answerSide] || "";
  const answerLabel = answerSide === "back" ? "Обратная сторона" : "Лицевая сторона";
  const answerPrompt = answerSide === "back" ? "Введите обратную сторону" : "Введите лицевую сторону";
  const inputAllowed = !studyRevealed && (
    (answerMode === "front-for-back" && promptSide === "front")
    || (answerMode === "back-for-front" && promptSide === "back")
    || answerMode === "both"
  );
  const answerInput = inputAllowed
    ? `<form class="study-answer-form" data-study-answer-form><label for="study-answer-input">${answerPrompt}</label><input id="study-answer-input" data-study-answer-input name="answer" type="text" autocomplete="off" placeholder="Ваш ответ"><button class="secondary-button" type="submit">Показать ответ</button></form>`
    : "";
  const gradeOptions = [[0, "Не помню"], [.5, "Трудно"], [.75, "Помню"], [1, "Легко"]];
  const intervalFor = (quality) => {
    const now = Date.now();
    const settings = studySettings || DEFAULT_DECK_SETTINGS;
    const initial = studyStates[card.id] || { ...SRS.defaultState(now), d: 1 };
    const result = SRS.applyAnswer(initial, quality, settings, Math.log(Math.max(0.1, settings.k)), now, {
      shiftC: settings.shiftC,
    });
    return formatInterval(Math.max(0, (result.newState.due - now) / (24 * 60 * 60 * 1000)));
  };
  const pending = studyPendingQuality !== null;
  studyCard.innerHTML = `<button type="button" class="study-card-menu" data-study-edit title="Изменить карточку">⋮</button>
    <div class="study-debug">n = ${Number(debugState.n) || 0}, p = ${(debugProbability * 100).toFixed(1)}%</div>
    <div class="study-card-face" data-study-reveal><div class="card-face-label">${promptSide === "front" ? "Лицевая сторона" : "Обратная сторона"}</div><div class="card-face-text ${promptSide === "back" ? "markdown-body" : ""}">${promptSide === "back" ? renderMarkdown(promptText) : escapeHtml(promptText)}</div>${answerInput}</div>
    <div class="study-card-answer" ${studyRevealed ? "" : "hidden"}><div class="card-face-label">${answerLabel}</div><div class="card-face-text ${answerSide === "back" ? "markdown-body" : ""}">${answerSide === "back" ? renderMarkdown(answerText) : escapeHtml(answerText)}</div>
      ${pending ? `<p class="study-feedback${studyAnswerFeedback === "incorrect" ? " study-feedback-incorrect" : ""}" role="status">${studyAnswerFeedback === "incorrect" ? "Неверно" : "Верно!"}</p>` : ""}
      <div class="study-grades">${gradeOptions.map(([quality, label]) => `<button type="button" data-study-quality="${quality}"${pending ? ` aria-pressed="${quality === studyPendingQuality}"` : ""}><span>${label}</span><small>${intervalFor(quality)}</small></button>`).join("")}</div>
      ${pending ? '<p class="study-continue-hint">Выберите оценку или нажмите в любом месте для продолжения</p>' : ""}
    </div>`;
}

function effectiveStudyAnswerMode(card) {
  const settings = studySettings || DEFAULT_DECK_SETTINGS;
  const raw = (card.answerMode && card.answerMode !== "deck" ? card.answerMode : settings.answerMode) || "front-for-back";
  if (["back-for-front", "back", "back-only", "reverse", "back-only-input"].includes(raw)) return "back-for-front";
  if (["both", "random", "always-input"].includes(raw)) return "both";
  if (raw === "cards" || raw === "none") return "none";
  return "front-for-back";
}

function effectiveShowFirst(card) {
  const settings = studySettings || DEFAULT_DECK_SETTINGS;
  return (card.showFirst && card.showFirst !== "deck" ? card.showFirst : settings.showFirst) || "random";
}

function chooseStudyDirection(card) {
  const showFirst = effectiveShowFirst(card);
  if (showFirst === "front" || showFirst === "back") return showFirst;
  return Math.random() < 0.5 ? "front" : "back";
}

function normalizeStudyAnswer(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^\p{L}\p{N}' -]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function studyAnswerCandidates(value) {
  const plain = String(value || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\/[^/\n]{1,40}\//g, " ")
    .replace(/[*_`~]/g, " ");
  const candidates = plain
    .split(/[,;|\n]+/)
    .map((part) => normalizeStudyAnswer(part))
    .filter(Boolean);
  return [...new Set(candidates)];
}

const STUDY_TIMING_STORAGE_KEY = "trainer-v2-study-timing";

function studyTimingKey(direction, answerLength) {
  const bucket = answerLength <= 4 ? "short" : answerLength <= 8 ? "medium" : "long";
  return `${direction}:${bucket}`;
}

function studyAnswerQuality(responseMs, answerLength, direction) {
  let timing = {};
  try { timing = JSON.parse(localStorage.getItem(STUDY_TIMING_STORAGE_KEY) || "{}"); } catch { timing = {}; }
  const key = studyTimingKey(direction, answerLength);
  const samples = Array.isArray(timing[key]) ? timing[key].filter(Number.isFinite) : [];
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted[Math.floor(sorted.length / 2)]
    : 1200 + Math.max(1, answerLength) * 450;
  const baseline = sorted.length >= 5 ? median : 1200 + Math.max(1, answerLength) * 450;
  timing[key] = [...samples, responseMs].slice(-20);
  try { localStorage.setItem(STUDY_TIMING_STORAGE_KEY, JSON.stringify(timing)); } catch {}
  if (responseMs <= baseline * 0.75) return 1;
  if (responseMs > baseline * 1.5) return 0.5;
  return 0.75;
}

function renderStudyCardEditor(card) {
  studyCard.innerHTML = cardEditTemplate(card);
  studyCard.querySelector("textarea")?.focus();
}

async function saveStudyCardEdit(formElement) {
  const cardId = formElement.dataset.cardId;
  const current = studyCards.find((item) => item.id === cardId) || await getCardForAction(cardId);
  if (!current) throw new Error("Карточка не найдена");
  const data = new FormData(formElement);
  const front = String(data.get("front") || "").trim();
  const back = String(data.get("back") || "").trim();
  if (!front || !back) throw new Error("Заполните обе стороны карточки");
  const path = current.path || cardPath(currentDeckSlug, cardId);
  const { path: ignoredPath, ...payload } = current;
  let updated = {
    ...payload,
    front,
    back,
    srsEnabled: data.get("srsEnabled") === "on",
    speakFront: data.get("speakFront") === "on",
    speakBack: data.get("speakBack") === "on",
  };
  updated = applyCardDeckSettings(updated, data);
  if (updated.front !== current.front) {
    delete updated.audioFront;
    delete updated.audioFrontSourceHash;
  }
  if (updated.back !== current.back) {
    delete updated.audioBack;
    delete updated.audioBackSourceHash;
  }
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updated),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось сохранить карточку");
  const directionChanged = effectiveShowFirst(current) !== effectiveShowFirst(updated);
  studyCards[0] = { ...updated, path };
  visibleCards = visibleCards.map((item) => item.id === cardId ? { ...updated, path } : item);
  if (directionChanged) {
    studyDirection = chooseStudyDirection(updated);
  }
  if (directionChanged || updated.front !== current.front || updated.back !== current.back
    || effectiveStudyAnswerMode(current) !== effectiveStudyAnswerMode(updated)) {
    stopStudyAudio();
    studyPendingQuality = null;
    studyRevealed = false;
    studyAnswerStartedAt = Date.now();
  }
  studyAudioKey = "";
  renderStudyCard();
  attachStudyAudioButtons();
  showToast("Карточка сохранена.");
}

function attachStudyAudioButtons() {
  const card = studyCards[0];
  if (!card) return;
  const promptLabel = studyCard.querySelector(".study-card-face .card-face-label");
  const answerLabel = studyCard.querySelector(".study-card-answer .card-face-label");
  const answerSide = studyDirection === "front" ? "back" : "front";
  [[promptLabel, studyDirection], [answerLabel, answerSide]].forEach(([label, side]) => {
    if (!label || label.querySelector(`[data-study-audio="${side}"]`)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "audio-button study-audio-button";
    button.dataset.studyAudio = side;
    button.textContent = "🔊";
    button.title = "Озвучить сторону";
    label.append(button);
  });
}

async function openStudyWorkspace(slug, name) {
  studySession += 1;
  studyPendingQuality = null;
  studyAnswerSubmitting = false;
  currentDeckSlug = slug;
  currentDeckName = name || slug;
  studyTitle.textContent = currentDeckName;
  deckList.hidden = true;
  document.querySelector(".topbar").hidden = true;
  cardWorkspace.hidden = true;
  studyWorkspace.hidden = false;
  studyCard.innerHTML = `<div class="study-empty">Загрузка карточек…</div>`;
  try {
    const [localState, settings, remote] = await Promise.all([
      TrainerSyncState.get(slug), loadDeckSettingsForStudy(slug),
      loadRemoteStudyState(slug).catch((error) => { showToast(`Статистика хранится локально: ${error.message}`); return null; }),
    ]);
    studyStates = mergeStudyStates(localState.cardStates || {}, remote?.cardStates || {});
    await TrainerSyncState.set(slug, { cardStates: studyStates });
    if (remote && Object.keys(studyStates).length) {
      try {
        studyStates = await saveRemoteStudyState(slug, studyStates);
      } catch (error) {
        showToast(`Статистика хранится локально: ${error.message}`);
      }
    }
    studySettings = settings;
    const now = Date.now();
    const dueIds = Object.entries(studyStates)
      .filter(([, state]) => dueTimeMs(state?.due) <= now)
      .sort((left, right) => compareStudyStates(left, right, studySettings, now))
      .map(([id]) => id);
    const response = await fetch(`/api/v2/decks/${encodeURIComponent(slug)}/study-cards`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dueIds, knownIds: Object.keys(studyStates), freshLimit: 50 }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Не удалось загрузить карточки для обучения");
    const incoming = [...new Map((result.cards || []).map((card) => [card.id, card])).values()];
    const dueSet = new Set(dueIds);
    const dueCards = incoming
      .filter((card) => dueSet.has(card.id))
      .sort((left, right) => compareStudyStates(
        [left.id, studyStates[left.id]],
        [right.id, studyStates[right.id]],
        studySettings,
        now,
      ));
    const freshCards = incoming.filter((card) => !dueSet.has(card.id));
    studyCards = [...dueCards, ...freshCards];
    studyRevealed = false;
    studyDirection = studyCards[0] ? chooseStudyDirection(studyCards[0]) : "front";
    studyAnswerStartedAt = Date.now();
    studyAnswerSubmitting = false;
    studyPendingQuality = null;
    studyAudioKey = "";
    renderStudyCard();
    attachStudyAudioButtons();
    maybePlayStudyAudio(studyCards[0], studyDirection);
  } catch (error) {
    studyCard.innerHTML = `<div class="study-empty">${escapeHtml(error.message)}</div>`;
  }
}

function closeStudyWorkspace() {
  stopStudyAudio();
  studySession += 1;
  studyWorkspace.hidden = true;
  deckList.hidden = false;
  document.querySelector(".topbar").hidden = false;
  currentDeckSlug = null;
}

async function gradeStudyCard(quality) {
  const card = studyCards[0];
  if (!card || studyGradeInProgress) return;
  stopStudyAudio();
  studyGradeInProgress = true;
  const session = studySession;
  const slug = currentDeckSlug;
  try {
    const settings = studySettings;
    const now = Date.now();
    const initial = studyStates[card.id] || { ...SRS.defaultState(now), d: 1 };
    const result = SRS.applyAnswer(initial, quality, settings, Math.log(Math.max(0.1, settings.k)), now, {
      shiftC: settings.shiftC,
    });
    studyStates[card.id] = result.newState;
    await TrainerSyncState.set(slug, { cardStates: studyStates });
    try {
      const synced = await saveRemoteStudyState(slug, studyStates);
      if (studySession === session) studyStates = synced;
    } catch (error) {
      showToast(`Статистика хранится локально: ${error.message}`);
    }
    if (studySession !== session) return;
    studyCards.shift();
    await refreshStudyQueue();
    studyRevealed = false;
    studyDirection = studyCards[0] ? chooseStudyDirection(studyCards[0]) : "front";
    studyAnswerStartedAt = Date.now();
    studyAnswerSubmitting = false;
    studyPendingQuality = null;
    studyAudioKey = "";
    renderStudyCard();
    attachStudyAudioButtons();
    maybePlayStudyAudio(studyCards[0], studyDirection);
  } finally {
    studyGradeInProgress = false;
  }
}

function openCardContextMenu(cardId, x, y) {
  contextCardId = cardId;
  cardContextMenu.hidden = false;
  cardContextMenu.style.left = `${Math.min(x, window.innerWidth - 180)}px`;
  cardContextMenu.style.top = `${Math.min(y, window.innerHeight - 100)}px`;
}

function closeCardContextMenu() {
  cardContextMenu.hidden = true;
  contextCardId = null;
}

async function uploadCardImage(slug, cardId, file) {
  if (!file || !file.size) return "";
  if (!file.type.startsWith("image/")) throw new Error("Можно загружать только изображения");
  if (file.size > 10 * 1024 * 1024) throw new Error("Изображение должно быть меньше 10 МБ");
  const extension = (file.name.split(".").pop() || "img").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "img";
  const imagePath = `/trainer/decks/${slug}/cards/${cardId}/image.${extension}`;
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(imagePath)}`, {
    method: "PUT", headers: { "Content-Type": file.type }, body: file,
  });
  if (!response.ok) throw new Error("Не удалось загрузить изображение");
  const imageUrl = `/api/v2/files?path=${encodeURIComponent(imagePath)}`;
  return `![${file.name.replace(/\.[^.]+$/, "")}](${imageUrl})`;
}

function insertAtCursor(textarea, value) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  textarea.value = `${textarea.value.slice(0, start)}${value}${textarea.value.slice(end)}`;
  textarea.selectionStart = textarea.selectionEnd = start + value.length;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

async function insertImageFile(textarea, file) {
  const formElement = textarea.closest("form");
  const cardId = formElement?.dataset.cardId;
  try {
    if (cardId && currentDeckSlug) {
      const markdown = await uploadCardImage(currentDeckSlug, cardId, file);
      insertAtCursor(textarea, markdown);
      showToast("Изображение вставлено.");
      return;
    }
    const pending = pendingPastedImages.get(formElement) || [];
    const index = pending.length;
    pending.push(file);
    pendingPastedImages.set(formElement, pending);
    insertAtCursor(textarea, `![${file.name.replace(/\.[^.]+$/, "") }](TRAINER_PENDING_IMAGE_${index})`);
    showToast("Изображение будет загружено при сохранении.");
  } catch (error) {
    showToast(error.message);
  }
}

async function handleImagePaste(event) {
  const textarea = event.target.closest("textarea");
  const clipboard = event.clipboardData;
  const file = [...(clipboard?.files || [])].find((item) => item.type.startsWith("image/"))
    || [...(clipboard?.items || [])].find((item) => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
  if (!textarea || !file) return;
  event.preventDefault();
  await insertImageFile(textarea, file);
}

async function handleImageDrop(event) {
  const textarea = event.target.closest("textarea");
  const file = [...(event.dataTransfer?.files || [])].find((item) => item.type.startsWith("image/"));
  if (!textarea || !file) return;
  event.preventDefault();
  await insertImageFile(textarea, file);
}

async function getCardForAction(cardId) {
  const cached = visibleCards.find((item) => item.id === cardId);
  if (cached) return cached;
  const path = cardPath(currentDeckSlug, cardId);
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`);
  if (!response.ok) return null;
  return { ...(await response.json()), id: cardId, path };
}

async function editCard(cardId) {
  closeCardContextMenu();
  const card = await getCardForAction(cardId);
  const item = cardList.querySelector(`[data-card-id="${CSS.escape(cardId)}"]`);
  if (!card || !item) return;
  item.innerHTML = cardEditTemplate(card);
  item.querySelector("textarea")?.focus();
}

async function deleteCard(cardId) {
  closeCardContextMenu();
  if (!window.confirm("Удалить эту карточку?")) return;
  const card = await getCardForAction(cardId);
  if (!card) return;
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(card.path)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Не удалось удалить карточку");
  visibleCards = visibleCards.filter((item) => item.id !== cardId);
  renderCards(visibleCards, { hasMore: cardsHasMore });
  showToast("Карточка удалена.");
}

function applyCardDeckSettings(target, data) {
  const result = { ...target };
  for (const field of ["showFirst", "answerMode"]) {
    const value = String(data.get(field) || "deck");
    if (value === "deck") delete result[field];
    else result[field] = value;
  }
  return result;
}

async function saveNewCard(formElement) {
  const data = new FormData(formElement);
  const front = String(data.get("front") || "").trim();
  let back = String(data.get("back") || "").trim();
  if (!front || !back || !currentDeckSlug) return;
  const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const insertIndex = Number(formElement.dataset.index) || 0;
  let existingCards = await loadCards(currentDeckSlug);
  let position = midpointPosition(existingCards, insertIndex);
  if (position === null) {
    existingCards = await normalizeCardPositions(existingCards);
    position = midpointPosition(existingCards, insertIndex);
  }
  let card = {
    id, front, back,
    position,
    srsEnabled: data.get("srsEnabled") === "on",
    speakFront: data.get("speakFront") === "on",
    speakBack: data.get("speakBack") === "on",
  };
  card = applyCardDeckSettings(card, data);
  const pendingImages = pendingPastedImages.get(formElement) || [];
  for (let index = 0; index < pendingImages.length; index += 1) {
    const imageMarkdown = await uploadCardImage(currentDeckSlug, id, pendingImages[index]);
    const token = `TRAINER_PENDING_IMAGE_${index}`;
    const placeholder = `![${pendingImages[index].name.replace(/\.[^.]+$/, "")}](${token})`;
    card.front = card.front.replaceAll(placeholder, imageMarkdown);
    card.back = card.back.replaceAll(placeholder, imageMarkdown);
  }
  pendingPastedImages.delete(formElement);
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(cardPath(currentDeckSlug, id))}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось создать карточку");
  activeInsertIndex = null;
  renderCards(await loadCards(currentDeckSlug));
  showToast("Карточка создана.");
}

async function createDeck(deck) {
  const response = await fetch("/api/v2/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: deck.subscriptionName,
      patterns: [`/trainer/decks/${deck.slug}/**`],
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось создать колоду");
  const deckPath = `/trainer/decks/${deck.slug}/deck.json`;
  try {
    const deckResponse = await fetch(`/api/v2/files?path=${encodeURIComponent(deckPath)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: deck.name,
        description: deck.description,
        settings: deck.settings || {},
      }),
    });
    const deckResult = await deckResponse.json().catch(() => ({}));
    if (!deckResponse.ok) throw new Error(deckResult.error || "Не удалось сохранить файл колоды");
  } catch (error) {
    await fetch(`/api/v2/subscriptions/${encodeURIComponent(deck.subscriptionName)}`, { method: "DELETE" }).catch(() => {});
    throw error;
  }
  return result;
}

async function loadDecks() {
  try {
    const response = await fetch("/api/v2/subscriptions?prefix=trainer:");
    if (!response.ok) throw new Error("Не удалось загрузить колоды");
    const result = await response.json();
    const decks = await Promise.all((result.subscriptions || []).map(async (subscription) => {
      const slug = subscription.name.slice("trainer:".length);
      let deckFile = {};
      try {
        const deckResponse = await fetch(`/api/v2/files?path=${encodeURIComponent(`/trainer/decks/${slug}/deck.json`)}`);
        if (deckResponse.ok) deckFile = await deckResponse.json();
      } catch {
        deckFile = {};
      }
      return {
        name: deckFile.name || slug,
        description: deckFile.description || `Подписка ${subscription.name}`,
        slug,
        subscriptionName: subscription.name,
      };
    }));
    await Promise.all(decks.map((deck, index) => TrainerSyncState.set(deck.slug, {
      rootHash: result.subscriptions[index].rootHash || null,
    }).catch(() => {})));
    renderDecks(decks);
  } catch {
    showToast("Не удалось загрузить список колод.");
  }
}

const proposalActionNames = {
  create_deck: "Создание колоды",
  update_deck: "Изменение колоды",
  update_deck_settings: "Изменение настроек колоды",
  delete_deck: "Удаление колоды",
  create_card: "Создание карточки",
  update_card: "Изменение карточки",
  update_card_settings: "Изменение настроек карточки",
  delete_card: "Удаление карточки",
  reorder_cards: "Изменение порядка карточек",
};

async function loadProposals() {
  if (!proposalPanel || !proposalList) return;
  try {
    const response = await fetch("/api/v2/proposals");
    if (!response.ok) throw new Error("Не удалось загрузить предложения");
    const result = await response.json();
    const proposals = (result.proposals || []).filter((item) => item.status === "pending");
    proposalPanel.hidden = proposals.length === 0;
    proposalList.innerHTML = proposals.map((proposal) => {
      const preview = proposal.preview || {};
      const title = proposalActionNames[preview.action] || preview.action || "Изменение";
      const details = preview.changes || preview;
      return `<article class="proposal-item" data-proposal-id="${escapeHtml(proposal.id)}">
        <h3>${escapeHtml(title)}${preview.slug ? ` · ${escapeHtml(preview.slug)}` : ""}</h3>
        <pre>${escapeHtml(JSON.stringify(details, null, 2))}</pre>
        <div class="proposal-actions">
          <button class="primary-button" type="button" data-proposal-action="approve">Одобрить</button>
          <button class="secondary-button danger-item" type="button" data-proposal-action="reject">Отклонить</button>
        </div>
      </article>`;
    }).join("");
  } catch (error) {
    proposalPanel.hidden = false;
    proposalList.innerHTML = `<div class="proposal-item">${escapeHtml(error.message)}</div>`;
  }
}

proposalList?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-proposal-action]");
  const item = event.target.closest("[data-proposal-id]");
  if (!button || !item) return;
  button.disabled = true;
  try {
    const action = button.dataset.proposalAction;
    const response = await fetch(`/api/v2/proposals/${encodeURIComponent(item.dataset.proposalId)}/${action}`, { method: "POST" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Не удалось обработать предложение");
    showToast(action === "approve" ? "Изменение применено." : "Предложение отклонено.");
    await Promise.all([loadProposals(), loadDecks()]);
  } catch (error) {
    button.disabled = false;
    showToast(error.message);
  }
});

refreshProposalsButton?.addEventListener("click", loadProposals);

function openContextMenu(deck, x, y) {
  contextDeck = deck;
  contextMenu.hidden = false;
  contextMenu.style.left = `${Math.min(x, window.innerWidth - 180)}px`;
  contextMenu.style.top = `${Math.min(y, window.innerHeight - 150)}px`;
}

function closeContextMenu() {
  contextMenu.hidden = true;
  contextDeck = null;
}

addButton.addEventListener("click", showModal);
emptyAddButton.addEventListener("click", showModal);
closeButton.addEventListener("click", hideModal);
cancelButton.addEventListener("click", hideModal);
backdrop.addEventListener("click", (event) => {
  if (event.target === backdrop) hideModal();
});
closeSettingsButton.addEventListener("click", closeSettings);
cancelSettingsButton.addEventListener("click", closeSettings);
settingsBackdrop.addEventListener("click", (event) => {
  if (event.target === settingsBackdrop) closeSettings();
});
settingsForm.addEventListener("submit", saveSettings);
settingsForm.addEventListener("input", renderSrsChart);
document.querySelector("#deck-speech-rate").addEventListener("input", (event) => {
  document.querySelector("#deck-speech-rate-value").textContent = `${Number(event.target.value).toFixed(2)}×`;
});
backToDecks.addEventListener("click", closeCardWorkspace);
backFromStudy.addEventListener("click", closeStudyWorkspace);

deckList.addEventListener("click", (event) => {
  if (event.target.closest(".menu-trigger")) return;
  const card = event.target.closest(".deck-card");
  if (card) openCardWorkspace(card.dataset.deck, card.querySelector("h2")?.textContent);
});

cardList.addEventListener("click", async (event) => {
  const loadMoreButton = event.target.closest("[data-load-more-cards]");
  if (loadMoreButton) {
    if (cardsLoading || !cardsHasMore) return;
    cardsLoading = true;
    loadMoreButton.disabled = true;
    loadMoreButton.textContent = "Загрузка…";
    try {
      const page = await loadCardsPage(currentDeckSlug, visibleCards.length, 50);
      visibleCards = visibleCards.concat(page.cards || []);
      cardsHasMore = Boolean(page.hasMore);
      renderCards(visibleCards, { hasMore: cardsHasMore });
    } catch (error) {
      loadMoreButton.disabled = false;
      loadMoreButton.textContent = "Загрузить ещё карточки";
      showToast(error.message);
    } finally {
      cardsLoading = false;
    }
    return;
  }
  const menuTrigger = event.target.closest(".card-menu-trigger");
  if (menuTrigger) {
    const item = menuTrigger.closest(".card-item");
    const rect = menuTrigger.getBoundingClientRect();
    openCardContextMenu(item.dataset.cardId, rect.left, rect.bottom + 6);
    event.stopPropagation();
    return;
  }
  const insertButton = event.target.closest("[data-insert-card]");
  if (insertButton) {
    activeInsertIndex = Number(insertButton.dataset.insertCard);
    try { renderCards(await loadCards(currentDeckSlug)); } catch (error) { showToast(error.message); }
    const inlineForm = cardList.querySelector("[data-card-form]");
    inlineForm?.querySelector("textarea")?.focus();
    return;
  }
  const face = event.target.closest("[data-toggle-card]");
  if (face) {
    const back = face.parentElement.querySelector(".card-back");
    back.hidden = !back.hidden;
    return;
  }
  if (event.target.closest("[data-cancel-card]")) {
    activeInsertIndex = null;
    renderCards(await loadCards(currentDeckSlug));
    return;
  }
});

cardList.addEventListener("submit", async (event) => {
  const cardForm = event.target.closest("[data-card-form]");
  if (!cardForm) return;
  event.preventDefault();
  const button = cardForm.querySelector("button[type=submit]");
  button.disabled = true;
  try { await saveNewCard(cardForm); } catch (error) { showToast(error.message); button.disabled = false; }
});

cardList.addEventListener("paste", handleImagePaste);
cardList.addEventListener("drop", handleImageDrop);

cardList.addEventListener("contextmenu", (event) => {
  const item = event.target.closest(".card-item");
  if (!item) return;
  event.preventDefault();
  event.stopPropagation();
  openCardContextMenu(item.dataset.cardId, event.clientX, event.clientY);
});

cardContextMenu.addEventListener("click", async (event) => {
  const action = event.target.closest("button")?.dataset.cardAction;
  if (!action || !contextCardId) return;
  try {
    if (action === "edit") await editCard(contextCardId);
    if (action === "delete") await deleteCard(contextCardId);
  } catch (error) {
    closeCardContextMenu();
    showToast(error.message);
  }
});

cardList.addEventListener("submit", async (event) => {
  const editForm = event.target.closest("[data-card-edit-form]");
  if (!editForm) return;
  event.preventDefault();
  const data = new FormData(editForm);
  const cardId = editForm.dataset.cardId;
  const current = await getCardForAction(cardId);
  if (!current) return;
  const { path, ...payload } = current;
  let back = String(data.get("back") || "").trim();
  const imageMarkdown = await uploadCardImage(currentDeckSlug, cardId, data.get("image"));
  if (imageMarkdown) back = `${back}${back ? "\n\n" : ""}${imageMarkdown}`;
  const updatedFields = applyCardDeckSettings({
    ...payload,
    front: String(data.get("front") || "").trim(),
    back,
    srsEnabled: data.get("srsEnabled") === "on",
    speakFront: data.get("speakFront") === "on",
    speakBack: data.get("speakBack") === "on",
  }, data);
  const response = await fetch(`/api/v2/files?path=${encodeURIComponent(path)}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updatedFields),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось сохранить карточку");
  const updated = { ...updatedFields, path };
  if (updated.front !== current.front) delete updated.audioFront;
  if (updated.back !== current.back) delete updated.audioBack;
  visibleCards = visibleCards.map((item) => item.id === cardId ? updated : item);
  renderCards(visibleCards, { hasMore: cardsHasMore });
  showToast("Карточка сохранена.");
});

cardList.addEventListener("click", async (event) => {
  if (!event.target.closest("[data-cancel-card-edit]")) return;
  renderCards(await loadCards(currentDeckSlug));
});

studyCard.addEventListener("click", async (event) => {
  if (studyAnswerSubmitting) return;
  if (event.target.closest("[data-study-edit]")) {
    const card = studyCards[0];
    if (card) renderStudyCardEditor(card);
    return;
  }
  if (event.target.closest("[data-cancel-card-edit]")) {
    renderStudyCard();
    attachStudyAudioButtons();
    return;
  }
  if (event.target.closest("[data-study-answer-form]")) return;
  const audioButton = event.target.closest("[data-study-audio]");
  if (audioButton) {
    event.stopPropagation();
    try { await playStudyAudio(studyCards[0], audioButton.dataset.studyAudio); } catch (error) { showToast(error.message); }
    return;
  }
  const grade = event.target.closest("[data-study-quality]");
  if (grade) {
    if (studyPendingQuality !== null) {
      studyPendingQuality = Number(grade.dataset.studyQuality);
      studyCard.querySelectorAll("[data-study-quality]").forEach((button) => {
        button.setAttribute("aria-pressed", String(button === grade));
      });
    } else {
      try { await gradeStudyCard(Number(grade.dataset.studyQuality)); } catch (error) { showToast(error.message); }
    }
    return;
  }
  if (event.target.closest("[data-study-reveal]")) {
    if (studyPendingQuality !== null) return;
    studyRevealed = true;
    renderStudyCard();
    attachStudyAudioButtons();
    maybePlayStudyAudio(studyCards[0], studyDirection === "front" ? "back" : "front");
    return;
  }
});

async function completeTypedStudyAnswer(card, quality, answerSide) {
  const session = studySession;
  stopStudyAudio();
  studyPendingQuality = quality;
  studyRevealed = true;
  studyAnswerSubmitting = false;
  renderStudyCard();
  attachStudyAudioButtons();
  const enabled = answerSide === "front" ? card.speakFront === true : card.speakBack === true;
  if (enabled) {
    playStudyAudio(card, answerSide).catch((error) => {
      if (session === studySession && studyCards[0]?.id === card.id) {
        showToast(`Не удалось воспроизвести озвучку: ${error.message}`);
      }
    });
  }
}

document.addEventListener("click", async (event) => {
  if (studyWorkspace.hidden || studyPendingQuality === null || studyGradeInProgress) return;
  if (studyCard.querySelector("[data-card-edit-form]")) return;
  if (event.target.closest("button, a, input, textarea, select, [contenteditable]")) return;
  try { await gradeStudyCard(studyPendingQuality); } catch (error) { showToast(error.message); }
});

async function submitTypedStudyAnswer(input, allowIncorrect) {
  if (!input || studyAnswerSubmitting || studyRevealed) return;
  const card = studyCards[0];
  if (!card) return;
  const answerSide = studyDirection === "front" ? "back" : "front";
  const typed = normalizeStudyAnswer(input.value);
  if (!typed) return;
  const candidates = studyAnswerCandidates(card[answerSide]);
  const correct = candidates.includes(typed);
  if (!correct && !allowIncorrect) return;
  studyAnswerSubmitting = true;
  studyAnswerFeedback = correct ? "correct" : "incorrect";
  const quality = correct
    ? studyAnswerQuality(Math.max(0, Date.now() - studyAnswerStartedAt), typed.length, studyDirection)
    : 0;
  try {
    await completeTypedStudyAnswer(card, quality, answerSide);
  } catch (error) {
    studyAnswerSubmitting = false;
    renderStudyCard();
    attachStudyAudioButtons();
    showToast(error.message);
  }
}

studyCard.addEventListener("input", (event) => {
  if (event.isComposing) return;
  submitTypedStudyAnswer(event.target.closest("[data-study-answer-input]"), false);
});

studyCard.addEventListener("keydown", (event) => {
  const input = event.target.closest("[data-study-answer-input]");
  if (!input || event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  submitTypedStudyAnswer(input, true);
});

studyCard.addEventListener("submit", (event) => {
  const answerForm = event.target.closest("[data-study-answer-form]");
  if (!answerForm) return;
  event.preventDefault();
  studyRevealed = true;
  renderStudyCard();
  attachStudyAudioButtons();
  maybePlayStudyAudio(studyCards[0], studyDirection === "front" ? "back" : "front");
});

studyCard.addEventListener("submit", async (event) => {
  const formElement = event.target.closest("[data-card-edit-form]");
  if (!formElement) return;
  event.preventDefault();
  const submitButton = formElement.querySelector("button[type=submit]");
  submitButton.disabled = true;
  try {
    await saveStudyCardEdit(formElement);
  } catch (error) {
    showToast(error.message);
    submitButton.disabled = false;
  }
});

let deckCreationInProgress = false;

async function submitDeck(event) {
  event.preventDefault();
  if (deckCreationInProgress) return;
  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const settings = {
    showFirst: String(formData.get("showFirst") || "random"),
    answerMode: String(formData.get("answerMode") || "front-for-back"),
    speechRate: Math.max(0.5, Math.min(2, Number(formData.get("speechRate")) || DEFAULT_DECK_SETTINGS.speechRate)),
  };
  if (!name) {
    showToast("Введите название колоды.");
    return;
  }
  const slug = makeSlug(name);
  const deck = { name, description, slug, subscriptionName: `trainer:${slug}`, settings };
  const submitButton = form.querySelector(".form-actions .primary-button");
  deckCreationInProgress = true;
  submitButton.disabled = true;
  submitButton.textContent = "Создание…";
  try {
    await createDeck(deck);
    try {
      const manifestResponse = await fetch(`/api/v2/subscriptions/${encodeURIComponent(deck.subscriptionName)}/manifest`);
      if (manifestResponse.ok) {
        const manifest = await manifestResponse.json();
        await TrainerSyncState.set(deck.slug, {
          rootHash: manifest.rootHash || null,
          eventCursor: manifest.eventCursor || 0,
        });
      }
    } catch {
      // Синхронизационное состояние можно получить при следующем запуске.
    }
    const currentDecks = [...deckList.querySelectorAll(".deck-card")].map((card) => ({
      name: card.querySelector("h2").textContent,
      description: card.querySelector("p").textContent,
      slug: card.dataset.deck,
      subscriptionName: `trainer:${card.dataset.deck}`,
    }));
    renderDecks([...currentDecks, deck]);
    hideModal();
    showToast("Колода создана.");
  } catch (error) {
    showToast(error.message);
  } finally {
    deckCreationInProgress = false;
    submitButton.disabled = false;
    submitButton.textContent = "Создать";
  }
}

// Прямой клик нужен и на мобильных браузерах; защита не допускает двойной запрос.
const submitButton = form.querySelector("button[type=submit]");
submitButton.type = "button";
submitButton.addEventListener("click", submitDeck);
form.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.tagName !== "TEXTAREA") submitDeck(event);
});

document.addEventListener("contextmenu", (event) => {
  const card = event.target.closest(".deck-card");
  if (!card) return;
  event.preventDefault();
  openContextMenu(card.dataset.deck, event.clientX, event.clientY);
});

async function deleteDeck(slug) {
  const subscriptionName = `trainer:${slug}`;
  try {
    const manifestResponse = await fetch(`/api/v2/subscriptions/${encodeURIComponent(subscriptionName)}/manifest`);
    if (manifestResponse.ok) {
      const manifest = await manifestResponse.json();
      for (const file of manifest.files || []) {
        if (!file.path) continue;
        await fetch(`/api/v2/files?path=${encodeURIComponent(file.path)}`, { method: "DELETE" });
      }
    }
  } catch {
    // Подписка всё равно будет удалена ниже.
  }
  const response = await fetch(`/api/v2/subscriptions/${encodeURIComponent(subscriptionName)}`, {
    method: "DELETE",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Не удалось удалить колоду");
}

document.addEventListener("click", (event) => {
  const trigger = event.target.closest(".menu-trigger");
  if (trigger) {
    const rect = trigger.getBoundingClientRect();
    openContextMenu(trigger.closest(".deck-card").dataset.deck, rect.left, rect.bottom + 6);
    return;
  }
  if (!event.target.closest("#context-menu")) closeContextMenu();
  if (!event.target.closest("#card-context-menu")) closeCardContextMenu();
});

contextMenu.addEventListener("click", async (event) => {
  const action = event.target.closest("button")?.dataset.action;
  if (!action) return;
  if (action === "delete") {
    const slug = contextDeck;
    closeContextMenu();
    if (!slug || !window.confirm(`Удалить колоду «${slug}»?`)) return;
    try {
      await deleteDeck(slug);
      await TrainerSyncState.remove(slug).catch(() => {});
      await loadDecks();
      showToast("Колода удалена.");
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (action === "settings") {
    const slug = contextDeck;
    closeContextMenu();
    if (slug) openSettings(slug);
    return;
  }
  if (action === "study") {
    const slug = contextDeck;
    closeContextMenu();
    if (slug) openStudyWorkspace(slug, slug);
    return;
  }
  const labels = { delete: "Удаление подключим позже." };
  showToast(labels[action]);
  closeContextMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideModal();
    closeContextMenu();
    closeCardContextMenu();
    if (!studyWorkspace.hidden) closeStudyWorkspace();
  }
});

loadDecks();
loadProposals();
