(function initializeTrainerSync() {
  "use strict";

  const els = {
    settings: document.querySelector("#settings"),
    settingsToggle: document.querySelector("#settings-toggle"),
    status: document.querySelector("#sync-status"),
    statusText: document.querySelector("#sync-status-text"),
    signedOut: document.querySelector("#account-signed-out"),
    signedIn: document.querySelector("#account-signed-in"),
    form: document.querySelector("#account-form"),
    username: document.querySelector("#account-username"),
    password: document.querySelector("#account-password"),
    register: document.querySelector("#account-register"),
    logout: document.querySelector("#account-logout"),
    syncNow: document.querySelector("#sync-now"),
    accountName: document.querySelector("#account-name"),
    message: document.querySelector("#account-message"),
    accountSettings: document.querySelector("#account-settings"),
  };

  let authenticated = false;
  let username = "";
  let revision = 0;
  let deckRevision = 0;
  let canEditDeck = localStorage.getItem("trainer-can-edit-deck") === "1";
  let syncing = false;
  let pending = false;
  let dirty = true;
  let debounceTimer = null;

  function setStatus(kind, text) {
    els.status.className = `sync-status ${kind}`;
    els.statusText.textContent = text;
  }

  function setMessage(text = "", error = false) {
    els.message.textContent = text;
    els.message.className = `account-message${error ? " error" : ""}`;
  }

  function renderAccount() {
    els.signedOut.hidden = authenticated;
    els.signedIn.hidden = !authenticated;
    els.accountName.textContent = username;
    window.dispatchEvent(new CustomEvent("trainer-deck-permission", {
      detail: { canEditDeck: canEditDeck && (authenticated || !navigator.onLine) },
    }));
    if (!authenticated) setStatus(navigator.onLine ? "offline" : "error", navigator.onLine ? "Только на устройстве" : "Нет сети");
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    if (!response.ok) {
      const error = new Error(data.error || `HTTP ${response.status}`);
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function syncedLabel() {
    return `Сохранено ${new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" }).format(new Date())}`;
  }

  function applySharedDeck(sharedDeck, mayEdit = canEditDeck) {
    if (!sharedDeck || typeof sharedDeck !== "object") return;
    if (mayEdit) window.TrainerData.mergePayload(sharedDeck);
    else window.TrainerData.replaceSharedDeck(sharedDeck);
  }

  async function pushWithConflictResolution(initialRevision) {
    let expectedRevision = initialRevision;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await api("/api/sync", {
          method: "PUT",
          body: JSON.stringify({
            revision: expectedRevision,
            deckRevision,
            payload: window.TrainerData.exportPayload(),
          }),
        });
        revision = result.revision;
        deckRevision = Number(result.deckRevision) || deckRevision;
        canEditDeck = result.canEditDeck === true;
        renderAccount();
        return;
      } catch (error) {
        if (error.status !== 409 || !error.data) throw error;
        window.TrainerData.mergePayload(error.data.payload || {});
        applySharedDeck(error.data.sharedDeck, error.data.canEditDeck === true);
        expectedRevision = error.data.revision;
        deckRevision = Number(error.data.deckRevision) || 0;
        canEditDeck = error.data.canEditDeck === true;
      }
    }
    throw new Error("Не удалось объединить одновременные изменения");
  }

  async function synchronize() {
    if (!authenticated || syncing || !navigator.onLine || !window.TrainerData) {
      if (syncing) pending = true;
      return;
    }
    syncing = true;
    pending = false;
    const shouldPush = dirty;
    dirty = false;
    window.clearTimeout(debounceTimer);
    setStatus("syncing", "Синхронизация…");
    setMessage("Синхронизация…");
    try {
      const previousRevision = revision;
      const previousDeckRevision = deckRevision;
      const remote = await api("/api/sync");
      const remoteRevision = Number(remote.revision) || 0;
      const remoteDeckRevision = Number(remote.deckRevision) || 0;
      const hasRemoteChanges = remoteRevision !== previousRevision || remoteDeckRevision !== previousDeckRevision;
      const firstSync = previousRevision === 0 && previousDeckRevision === 0;
      revision = remoteRevision;
      deckRevision = remoteDeckRevision;
      canEditDeck = remote.canEditDeck === true;
      if (firstSync || hasRemoteChanges || shouldPush) {
        window.TrainerData.mergePayload(remote.payload || {});
        applySharedDeck(remote.sharedDeck);
      }
      renderAccount();
      if (shouldPush) await pushWithConflictResolution(revision);
      setStatus("synced", syncedLabel());
      setMessage("Все изменения сохранены на сервере.");
    } catch (error) {
      dirty = true;
      if (error.status === 401) {
        authenticated = false;
        username = "";
        canEditDeck = false;
        renderAccount();
        setMessage("Сессия закончилась. Войдите снова.", true);
      } else {
        setStatus("error", navigator.onLine ? "Ошибка синхронизации" : "Нет сети");
        setMessage(error.message || "Не удалось синхронизировать данные.", true);
      }
    } finally {
      syncing = false;
      if (pending) scheduleSync(250);
    }
  }

  function scheduleSync(delay = 1500) {
    dirty = true;
    if (!authenticated) {
      renderAccount();
      return;
    }
    pending = true;
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(synchronize, delay);
  }

  async function checkAccount() {
    if (!navigator.onLine) {
      renderAccount();
      return;
    }
    try {
      const account = await api("/api/account");
      authenticated = true;
      username = account.username;
      canEditDeck = account.canEditDeck === true;
      dirty = false;
      renderAccount();
      await synchronize();
    } catch (error) {
      authenticated = false;
      username = "";
      canEditDeck = false;
      renderAccount();
      if (error.status !== 401) {
        setStatus("error", "Сервер недоступен");
        setMessage("Сервер синхронизации недоступен. Локальная работа продолжает сохраняться.", true);
      }
    }
  }

  async function authenticate(mode) {
    const login = els.username.value.trim();
    const password = els.password.value;
    if (!login || password.length < 8) {
      setMessage("Введите логин и пароль не короче 8 символов.", true);
      return;
    }
    setMessage(mode === "register" ? "Создаём аккаунт…" : "Выполняем вход…");
    try {
      const account = await api(`/api/${mode}`, {
        method: "POST",
        body: JSON.stringify({ username: login, password }),
      });
      authenticated = true;
      username = account.username;
      canEditDeck = account.canEditDeck === true;
      els.password.value = "";
      revision = 0;
      deckRevision = 0;
      dirty = false;
      renderAccount();
      await synchronize();
    } catch (error) {
      setMessage(error.message || "Не удалось выполнить вход.", true);
    }
  }

  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    void authenticate("login");
  });

  els.register.addEventListener("click", () => void authenticate("register"));

  els.logout.addEventListener("click", async () => {
    try {
      await api("/api/logout", { method: "POST", body: "{}" });
    } catch {
      // The local session state still needs to be cleared if the server is unreachable.
    }
    authenticated = false;
    username = "";
    revision = 0;
    deckRevision = 0;
    canEditDeck = false;
    dirty = true;
    renderAccount();
    setMessage("Вы вышли. Данные на устройстве сохранены.");
  });

  els.syncNow.addEventListener("click", () => void synchronize());

  els.status.addEventListener("click", () => {
    els.settings.hidden = false;
    els.settingsToggle.setAttribute("aria-expanded", "true");
    els.accountSettings.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  window.addEventListener("trainer-data-changed", () => scheduleSync());
  window.addEventListener("online", () => {
    if (authenticated) void synchronize();
    else void checkAccount();
  });
  window.addEventListener("offline", () => setStatus("error", "Нет сети"));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && authenticated) void synchronize();
  });
  window.setInterval(() => {
    if (authenticated && !document.hidden) void synchronize();
  }, 60000);

  renderAccount();
  void checkAccount();
})();
