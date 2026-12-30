const addButton = document.querySelector("#add-deck-button");
const emptyAddButton = document.querySelector("#empty-add-button");
const backdrop = document.querySelector("#modal-backdrop");
const closeButton = document.querySelector("#close-modal-button");
const cancelButton = document.querySelector("#cancel-button");
const form = document.querySelector("#deck-form");
const contextMenu = document.querySelector("#context-menu");
const toast = document.querySelector("#toast");
const deckList = document.querySelector("#deck-list");
const settingsBackdrop = document.querySelector("#settings-backdrop");
const closeSettingsButton = document.querySelector("#close-settings-button");
const cancelSettingsButton = document.querySelector("#cancel-settings-button");
const settingsForm = document.querySelector("#settings-form");
const settingsDeckName = document.querySelector("#settings-deck-name");
const settingsChart = document.querySelector("#settings-chart");
const settingsIntervals = document.querySelector("#settings-intervals");
let contextDeck = null;
let settingsDeckSlug = null;

const DEFAULT_DECK_SETTINGS = Object.freeze({
  order: "frequency",
  showFirst: "random",
  answerMode: "front-for-back",
  srsEnabled: true,
  pTarget: 0.75,
  lambdaStat: 0.15,
  lrLogK: 0.05,
  batchSize: 20,
  qCeil100: 0.875,
  k: 0.895928,
  curveB: 118687.789,
  minIntervalMinutes: 10,
  enableKTraining: true,
});
const K_MIN = 0.1;
const K_MAX = 2;
const B_MIN = 0.01;
const B_MAX = 1_000_000;

function normalizedLog(value, min, max) {
  return (Math.log(Math.max(min, Math.min(max, value))) - Math.log(min)) / (Math.log(max) - Math.log(min));
}

function valueFromNormalizedLog(value, min, max) {
  return Math.exp(Math.log(min) + Math.max(0, Math.min(1, value)) * (Math.log(max) - Math.log(min)));
}

function formatB(value) {
  if (value < 1) return value.toPrecision(3);
  if (value < 1000) return value.toFixed(1);
  return Math.round(value).toLocaleString("ru-RU");
}

function curveBFromNormalized(value, k) {
  return valueFromNormalizedLog(value, B_MIN, B_MAX);
}

function normalizedFromCurveB(curveB, k) {
  return normalizedLog(curveB, B_MIN, B_MAX);
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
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
  if (days < 1 / 24) return `${Math.max(1, Math.round(days * 24 * 60))} мин`;
  if (days < 1) return `${Math.round(days * 24)} ч`;
  if (days < 30) return `${Math.round(days)} дн`;
  return `${(days / 30).toFixed(1)} мес`;
}

function settingsFromForm() {
  const data = new FormData(settingsForm);
  const kNormalized = Number(data.get("k"));
  const k = valueFromNormalizedLog(Number.isFinite(kNormalized) ? kNormalized : normalizedLog(DEFAULT_DECK_SETTINGS.k, K_MIN, K_MAX), K_MIN, K_MAX);
  const bNormalized = Number(data.get("curveB"));
  const curveB = curveBFromNormalized(Number.isFinite(bNormalized) ? bNormalized : normalizedFromCurveB(DEFAULT_DECK_SETTINGS.curveB, k), k);
  return {
    order: String(data.get("order") || DEFAULT_DECK_SETTINGS.order),
    showFirst: String(data.get("showFirst") || DEFAULT_DECK_SETTINGS.showFirst),
    answerMode: String(data.get("answerMode") || DEFAULT_DECK_SETTINGS.answerMode),
    srsEnabled: data.get("srsEnabled") === "on",
    pTarget: Number(data.get("pTarget")) || DEFAULT_DECK_SETTINGS.pTarget,
    lambdaStat: Number(data.get("lambdaStat")) || DEFAULT_DECK_SETTINGS.lambdaStat,
    lrLogK: Number(data.get("lrLogK")) || DEFAULT_DECK_SETTINGS.lrLogK,
    batchSize: Number(data.get("batchSize")) || DEFAULT_DECK_SETTINGS.batchSize,
    qCeil100: Number(data.get("qCeil100")) || DEFAULT_DECK_SETTINGS.qCeil100,
    k,
    curveB,
    minIntervalMinutes: Number(data.get("minIntervalMinutes")) || DEFAULT_DECK_SETTINGS.minIntervalMinutes,
    enableKTraining: data.get("enableKTraining") === "on",
  };
}

function fillSettingsForm(settings) {
  const value = { ...DEFAULT_DECK_SETTINGS, ...(settings || {}) };
  for (const [name, field] of Object.entries({
    order: "#settings-order", showFirst: "#settings-show-first", answerMode: "#settings-answer-mode",
    pTarget: "#settings-p-target", lambdaStat: "#settings-lambda", lrLogK: "#settings-lr",
    batchSize: "#settings-batch", qCeil100: "#settings-q-ceil", minIntervalMinutes: "#settings-min-interval",
  })) document.querySelector(field).value = value[name];
  const kSlider = normalizedLog(value.k, K_MIN, K_MAX);
  document.querySelector("#settings-k").value = kSlider;
  document.querySelector("#settings-b").value = normalizedFromCurveB(value.curveB, value.k);
  document.querySelector("#settings-srs-enabled").checked = Boolean(value.srsEnabled);
  document.querySelector("#settings-train-k").checked = Boolean(value.enableKTraining);
  document.querySelector("#settings-k-value").textContent = Number(value.k).toFixed(3);
  document.querySelector("#settings-b-value").textContent = formatB(Number(value.curveB));
}

function renderSrsChart() {
  if (!window.SRS) return;
  const settings = settingsFromForm();
  document.querySelector("#settings-k-value").textContent = settings.k.toFixed(3);
  document.querySelector("#settings-b-value").textContent = formatB(settings.curveB);
  const logK = Math.log(Math.max(0.1, settings.k));
  const values = Array.from({ length: 20 }, (_, index) => SRS.intervalDaysForRepetition(index + 1, 1, logK, settings.pTarget, {
    curveB: settings.curveB,
    minIntervalMinutes: settings.minIntervalMinutes,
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

let deckCreationInProgress = false;

async function submitDeck(event) {
  event.preventDefault();
  if (deckCreationInProgress) return;
  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const settings = {
    order: String(formData.get("order") || "frequency"),
    showFirst: String(formData.get("showFirst") || "random"),
    answerMode: String(formData.get("answerMode") || "front-for-back"),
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
  if (!event.target.closest(".context-menu")) closeContextMenu();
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
  const labels = { study: "Обучение подключим позже.", edit: "Редактирование подключим позже.", delete: "Удаление подключим позже." };
  showToast(labels[action]);
  closeContextMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideModal();
    closeContextMenu();
  }
});

loadDecks();
