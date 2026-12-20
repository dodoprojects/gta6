// Leonida Map: serves the static app from ./public and the map tiles from ./data/tiles.
// It listens only inside the server (127.0.0.1); Caddy passes visitors to it over HTTPS.
// No dependencies: plain Node.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 3010);
const PUBLIC = path.join(__dirname, "public");
const TILES = process.env.TILES_DIR || path.join(__dirname, "data", "tiles");
const NIGHT = process.env.NIGHT_TILES_DIR || path.join(__dirname, "data", "tiles-night");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"
};
// Always revalidate the app shell and data so updates show up; tiles and fonts can be cached for long.
const NO_CACHE = new Set(["/", "/index.html", "/sw.js", "/config.js", "/app.js", "/styles.css", "/manifest.webmanifest"]);

function send(res, status, body, type) {
  res.writeHead(status, { "Content-Type": type || "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

function serveFile(req, res, root, rel, cache) {
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep) && file !== root) return send(res, 403, "Forbidden");
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, "Not found");
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": st.size, "ETag": etag, "Cache-Control": cache, "X-Content-Type-Options": "nosniff"
    };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch (e) { return send(res, 400, "Bad request"); }
  if (p.includes("\0")) return send(res, 400, "Bad request");

  if (p.startsWith("/tiles/")) return serveFile(req, res, TILES, p.slice(7), "public, max-age=2592000");
  if (p.startsWith("/tiles-night/")) return serveFile(req, res, NIGHT, p.slice(13), "public, max-age=2592000");
  if (p === "/") p = "/index.html";
  const cache = NO_CACHE.has(p) || p.startsWith("/places/") ? "no-cache" : "public, max-age=604800";
  serveFile(req, res, PUBLIC, p.slice(1), cache);
});

server.listen(PORT, "127.0.0.1", () => console.log(`Leonida Map running on port ${PORT}`));
