const CACHE = "math-trainer-v33";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=33",
  "./srs.js?v=33",
  "./app.js?v=33",
  "./sync.js?v=33",
  "./words.json",
  "./word-frequency-index.json",
  "./irregular-verbs.json",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.pathname.startsWith("/api/") || url.origin !== self.location.origin) return;

  const isNavigation = event.request.mode === "navigate";
  const isVersionedCode = /\/(styles\.css|srs\.js|app\.js|sync\.js)$/.test(url.pathname);
  if (isNavigation || isVersionedCode) {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(async () => (
        (await caches.match(event.request))
        || (isNavigation ? caches.match("./index.html") : undefined)
      )),
    );
    return;
  }

  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    }
    return response;
  })));
});
