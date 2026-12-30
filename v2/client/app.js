const addButton = document.querySelector("#add-deck-button");
const emptyAddButton = document.querySelector("#empty-add-button");
const backdrop = document.querySelector("#modal-backdrop");
const closeButton = document.querySelector("#close-modal-button");
const cancelButton = document.querySelector("#cancel-button");
const form = document.querySelector("#deck-form");
const contextMenu = document.querySelector("#context-menu");
const toast = document.querySelector("#toast");
const deckList = document.querySelector("#deck-list");
let contextDeck = null;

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
  return result;
}

async function loadDecks() {
  try {
    const response = await fetch("/api/v2/subscriptions?prefix=trainer:");
    if (!response.ok) throw new Error("Не удалось загрузить колоды");
    const result = await response.json();
    const decks = (result.subscriptions || []).map((subscription) => {
      const slug = subscription.name.slice("trainer:".length);
      return {
        name: slug,
        description: `Подписка ${subscription.name}`,
        slug,
        subscriptionName: subscription.name,
      };
    });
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

let deckCreationInProgress = false;

async function submitDeck(event) {
  event.preventDefault();
  if (deckCreationInProgress) return;
  const formData = new FormData(form);
  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim();
  if (!name) {
    showToast("Введите название колоды.");
    return;
  }
  const slug = makeSlug(name);
  const deck = { name, description, slug, subscriptionName: `trainer:${slug}` };
  const submitButton = form.querySelector("button[type=submit]");
  deckCreationInProgress = true;
  submitButton.disabled = true;
  submitButton.textContent = "Создание…";
  try {
    await createDeck(deck);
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
form.addEventListener("submit", submitDeck);
form.querySelector("button[type=submit]").addEventListener("click", submitDeck);

document.addEventListener("contextmenu", (event) => {
  const card = event.target.closest(".deck-card");
  if (!card) return;
  event.preventDefault();
  openContextMenu(card.dataset.deck, event.clientX, event.clientY);
});

async function deleteDeck(slug) {
  const subscriptionName = `trainer:${slug}`;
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
      await loadDecks();
      showToast("Колода удалена.");
    } catch (error) {
      showToast(error.message);
    }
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
