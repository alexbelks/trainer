(function initializeSyncState(globalScope) {
  "use strict";

  const DATABASE_NAME = "trainer-v2-local";
  const STORE_NAME = "deck-sync";
  const VERSION = 1;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "deck" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function get(deck) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(deck);
      request.onsuccess = () => { database.close(); resolve(request.result || { deck, rootHash: null, eventCursor: 0 }); };
      request.onerror = () => { database.close(); reject(request.error); };
    });
  }

  async function set(deck, values) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(deck);
      request.onsuccess = () => {
        const current = request.result || {};
        const next = { ...current, ...values, deck };
        if (values.cardStates) {
          next.cardStates = { ...current.cardStates };
          for (const [id, state] of Object.entries(values.cardStates)) {
            const existing = next.cardStates[id];
            if (!existing || (Number(state?.last) || 0) >= (Number(existing.last) || 0)) {
              next.cardStates[id] = state;
            }
          }
        }
        store.put(next);
      };
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onabort = transaction.onerror = () => { database.close(); reject(transaction.error); };
    });
  }

  async function remove(deck) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME).delete(deck);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  globalScope.TrainerSyncState = Object.freeze({ get, set, remove });
})(window);
