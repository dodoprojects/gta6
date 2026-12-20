// Leonida Map service worker: app shell precache, data stale-while-revalidate, tiles cache-first.
const VERSION = "v10";
const SHELL = `lm-shell-${VERSION}`, DATA = `lm-data-${VERSION}`, TILES = "lm-tiles-v1";
const TILE_LIMIT = 4000;
const SHELL_FILES = [
  "./", "index.html", "styles.css", "app.js", "config.js", "icons.js", "manifest.webmanifest",
  "vendor/leaflet.js", "vendor/leaflet.css", "vendor/leaflet.markercluster.js", "vendor/MarkerCluster.css",
  "fonts/anton-latin-400-normal.woff2", "fonts/inter-latin-400-normal.woff2", "fonts/inter-latin-600-normal.woff2", "fonts/inter-latin-800-normal.woff2",
  "img/icon-192.png", "img/icon-512.png",
  "places/categories.json", "places/markers.json", "places/labels.json"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![SHELL, DATA, TILES].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  if (keys.length > TILE_LIMIT) await Promise.all(keys.slice(0, keys.length - TILE_LIMIT).map(k => c.delete(k)));
}
let trimTimer;

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isTile = /\/tiles(-night)?\/.*\.(jpg|webp)$/.test(url.pathname);

  if (isTile) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") {
        c.put(req, res.clone());
        clearTimeout(trimTimer); trimTimer = setTimeout(trimTiles, 5000);
      }
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;

  if (url.pathname.includes("/places/")) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = (await c.match(req)) || (await caches.match(req));
      const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: req.mode === "navigate" }).then(hit => hit || fetch(req).catch(() => caches.match("index.html"))));
});
