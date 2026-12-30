const addButton = document.querySelector("#add-deck-button");
const emptyAddButton = document.querySelector("#empty-add-button");
const backdrop = document.querySelector("#modal-backdrop");
const closeButton = document.querySelector("#close-modal-button");
const cancelButton = document.querySelector("#cancel-button");
const form = document.querySelector("#deck-form");
const contextMenu = document.querySelector("#context-menu");
const toast = document.querySelector("#toast");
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

form.addEventListener("submit", (event) => {
  event.preventDefault();
  showToast("Форма готова. Сохранение подключим позже.");
  hideModal();
});

document.addEventListener("contextmenu", (event) => {
  const card = event.target.closest(".deck-card");
  if (!card) return;
  event.preventDefault();
  openContextMenu(card.dataset.deck, event.clientX, event.clientY);
});

document.addEventListener("click", (event) => {
  const trigger = event.target.closest(".menu-trigger");
  if (trigger) {
    const rect = trigger.getBoundingClientRect();
    openContextMenu(trigger.closest(".deck-card").dataset.deck, rect.left, rect.bottom + 6);
    return;
  }
  if (!event.target.closest(".context-menu")) closeContextMenu();
});

contextMenu.addEventListener("click", (event) => {
  const action = event.target.closest("button")?.dataset.action;
  if (!action) return;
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
