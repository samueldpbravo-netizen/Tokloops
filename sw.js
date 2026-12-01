// Service worker: laat de app-bestanden offline werken.
// Network-first: altijd de nieuwste versie als er internet is, anders uit de cache.
// Verhoog CACHE bij grote wijzigingen zodat oude bestanden opgeruimd worden.
const CACHE = "tokloops-v2";
const SHELL = [
  "./",
  "index.html",
  "style.css",
  "app.js",
  "firebase-config.js",
  "manifest.json",
  "icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Alleen eigen bestanden en de Firebase-SDK (gstatic) cachen.
  // Inlogpagina's (/__/auth/...) altijd via het netwerk.
  if (url.origin === location.origin && url.pathname.startsWith("/__/")) return;
  if (url.origin !== location.origin && url.hostname !== "www.gstatic.com") return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        // Offline openen vanaf het beginscherm: toon de app.
        if (req.mode === "navigate") return caches.match("index.html");
        return Response.error();
      })
  );
});
