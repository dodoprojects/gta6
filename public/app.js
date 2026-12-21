/* Leonida Map — unofficial GTA VI interactive map.
   Coordinates are GTADB metres: x east, y north. Leaflet LatLng = [y, x]. */
(function () {
  "use strict";
  const CFG = window.LEONIDA_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("lm." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("lm." + k, JSON.stringify(v)); } catch (e) {} }
  };
  // Player profiles: each keeps its own found items, pins and filters on this device.
  const PROFILE = store.get("profile", "default");
  const pkey = k => (PROFILE === "default" ? k : PROFILE + "." + k);
  const pstore = { get: (k, d) => store.get(pkey(k), d), set: (k, v) => store.set(pkey(k), v) };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isPhone = () => matchMedia("(max-width:700px)").matches;

  // ---------- map ----------
  // 1024 px at zoom 0 covers 32768 m, origin (0,0) at the centre — matches GTADB's tile pyramid.
  const CRS = L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1 / 32, 512, -1 / 32, 512) });
  const LEONIDA = L.latLngBounds([-8500, -9900], [10100, 3300]);
  const TILE_BOUNDS = L.latLngBounds([-10112, -12032], [12032, 5120]);

  const map = L.map("map", {
    crs: CRS, minZoom: 0, maxZoom: CFG.maxZoom || 8, zoomSnap: 0, zoomDelta: 1, wheelPxPerZoomLevel: 60, wheelDebounceTime: 10,
    maxBounds: TILE_BOUNDS.pad(0.05), maxBoundsViscosity: 0.8, attributionControl: false, zoomControl: false,
    preferCanvas: false, tapHold: true
  });

  // ---------- map styles ----------
  const STYLES = CFG.styles || { game: { name: "In-game", url: CFG.tileUrl || "tiles/{z}/{z},{y},{x}.jpg", fallback: CFG.fallbackTileUrl, maxNativeZoom: CFG.maxNativeZoom || 6, background: "#2f90b0" } };
  let tiles = null, backdrop = null;
  function setStyle(key) {
    if (!STYLES[key]) key = Object.keys(STYLES)[0];
    const st = STYLES[key];
    const layer = L.tileLayer(st.url, {
      minZoom: 0, maxZoom: CFG.maxZoom || 8, maxNativeZoom: st.maxNativeZoom || 6, noWrap: true,
      bounds: TILE_BOUNDS, keepBuffer: 4, updateWhenIdle: false, updateWhenZooming: false
    });
    if (st.fallback) layer.on("tileerror", e => {
      const img = e.tile;
      if (img.dataset.fb) return;
      img.dataset.fb = 1;
      img.src = L.Util.template(st.fallback, e.coords);
    });
    if (tiles) map.removeLayer(tiles);
    if (backdrop) map.removeLayer(backdrop);
    // One low-detail picture of the whole map sits behind the detailed squares, so the hairline
    // gaps the browser leaves between squares at in-between zoom levels show matching colours.
    if (st.backdrop) backdrop = L.imageOverlay(st.backdrop.url, st.backdrop.bounds, { pane: "tilePane", zIndex: 0, interactive: false }).addTo(map);
    tiles = layer.addTo(map);
    map.getContainer().style.background = st.background || "";
    document.body.dataset.style = key;
    document.documentElement.style.background = st.background || "";
    const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = key === "night" ? "#13212c" : "#fbfcfd";
    store.set("style", key);
    document.querySelectorAll("[data-style]").forEach(b => b.classList.toggle("on", b.dataset.style === key));
  }
  setStyle(store.get("style", "game"));

  const saved = store.get("view", null);
  const hashView = parseHash();
  if (hashView && hashView.x != null) map.setView([hashView.y, hashView.x], hashView.z);
  else if (saved) map.setView([saved.y, saved.x], saved.z);
  else map.fitBounds(LEONIDA, { animate: false });

  // ---------- state ----------
  let CATS = [], catById = {}, MARKERS = [], byId = {};
  const found = new Set(pstore.get("found", []));
  let custom = pstore.get("custom", []);
  let enabled = pstore.get("enabled", null);
  let hideFound = pstore.get("hideFound", false);
  let showLabels = store.get("labels", true);
  let selectedId = null;

  // ---------- icons ----------
  const SIZES = { s: 0.8, m: 1, l: 1.25, xl: 1.55 };
  const OGM_BASE = "https://gta6.fbritoferreira.com/";
  const isBig = cat => cat.group === "Buildings" || cat.count > 150;
  // Icons in the game's map style: a solid silhouette in the category colour with a dark outline.
  const INK = "#141218";
  function iconSvg(cat, shadow) {
    const body = window.ICONS[cat.icon] || "";
    const sh = shadow ? `<g transform="translate(0 22)" fill="#000" fill-opacity=".35" stroke="#000" stroke-opacity=".35" stroke-width="64" stroke-linejoin="round">${body}</g>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-48 -48 608 630">${sh}<g fill="${INK}" stroke="${INK}" stroke-width="64" stroke-linejoin="round">${body}</g>`
      + `<g fill="${cat.color}">${body}</g></svg>`;
  }
  function blipHtml(cat, extra = "") {
    const inner = cat.blip ? `<img src="${esc(cat.blip)}" alt="">` : iconSvg(cat);
    return `<span class="tile ${extra}" style="--c:${cat.color}">${inner}</span>`;
  }
  // Each icon is drawn once into an image and reused, so zooming doesn't redraw thousands of shapes.
  const urlCache = {};
  function iconUrl(cat) {
    if (cat.blip) return cat.blip;
    const k = cat.icon + cat.color;
    return urlCache[k] || (urlCache[k] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(iconSvg(cat, true)));
  }
  // ---------- drawing ----------
  // Every icon is drawn onto one canvas and only what's on screen is redrawn, so the map stays
  // smooth with thousands of places. When zoomed out, overlapping icons are thinned out.
  const imgCache = {};
  function imgFor(cat) {
    const u = iconUrl(cat);
    let im = imgCache[u];
    if (!im) { im = imgCache[u] = new Image(); im.onload = scheduleDraw; im.src = u; }
    return im;
  }
  function catFor(m) { return m.col ? Object.assign({}, catById[m.c], { id: "custom-" + m.col, color: m.col }) : catById[m.c]; }
  let visible = [];   // markers to draw, most important first
  let hits = [];      // what was drawn last time: [x, y, radius, id] in layer pixels
  function refreshVisible() {
    const rank = c => (c.id === "custom" ? 0 : isBig(c) ? 2 : 1);
    visible = MARKERS.filter(m => enabled[m.c] && !(hideFound && found.has(m.id)));
    visible.sort((a, b) => rank(catById[a.c]) - rank(catById[b.c]));
    visible.forEach(m => { if (m.px == null) { m.px = m.x / 32 + 512; m.py = -m.y / 32 + 512; } });
    // Decide once, per zoom level, which icons fit without piling up. An icon that fits at one level
    // stays at every closer level, so zooming only ever adds icons and nothing shuffles around.
    const placed = [];
    visible.forEach(m => { m.minZ = 99; });
    for (let z = 0; z <= 6; z++) {
      const scale = Math.pow(2, z), cell = 22 * scaleAt(z), used = new Set();
      const key = m => Math.floor(m.px * scale / cell) + "," + Math.floor(m.py * scale / cell);
      placed.forEach(m => used.add(key(m)));
      for (const m of visible) {
        if (m.minZ <= z) continue;
        if (z < 4.5 && catById[m.c].group === "Buildings") continue;
        const k = key(m);
        if (z < 6 && used.has(k)) continue;
        used.add(k); m.minZ = z; placed.push(m);
      }
    }
    visible.forEach(m => { if (m.minZ === 99) m.minZ = 6; });
    scheduleDraw();
  }
  function refreshCat() { refreshVisible(); }
  function refreshAll() { refreshVisible(); }
  function scaleAt(z) { return Math.min(1, Math.max(0.7, 0.7 + (z - 1.5) * 0.12)) * (SIZES[store.get("iconSize", "m")] || 1); }
  function iconScale() { return scaleAt(map.getZoom()); }
  function drawIcons(r) {
    const ctx = r._ctx, b = r._bounds, z = map.getZoom();
    const scale = Math.pow(2, z), o = map.getPixelOrigin(), k = iconScale();
    const pad = 24;
    hits = [];
    let sel = null;
    for (const m of visible) {
      const x = m.px * scale - o.x, y = m.py * scale - o.y;
      if (x < b.min.x - pad || x > b.max.x + pad || y < b.min.y - pad || y > b.max.y + pad) continue;
      if (m.id === selectedId) { sel = [m, x, y]; continue; }
      if (z < m.minZ - 0.0001) continue;
      const cat = catFor(m), im = imgFor(cat);
      if (!im.complete || !im.naturalWidth) continue;
      const w = (isBig(cat) ? 20 : 24) * k;
      ctx.globalAlpha = found.has(m.id) ? 0.4 : 1;
      ctx.drawImage(im, x - w / 2, y - w / 2, w, w);
      hits.push([x, y, w / 2, m.id]);
    }
    ctx.globalAlpha = 1;
    if (sel) {
      const [m, x, y] = sel, cat = catFor(m), im = imgFor(cat), w = 24 * 1.45 * (SIZES[store.get("iconSize", "m")] || 1);
      ctx.save();
      ctx.shadowColor = cat.color; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(x, y, w * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fill();
      ctx.restore();
      if (im.complete && im.naturalWidth) ctx.drawImage(im, x - w / 2, y - w / 2, w, w);
      hits.push([x, y, w / 2, m.id]);
    }
  }
  const IconLayer = L.Canvas.extend({
    options: { padding: 0.3 },
    // Like L.Canvas._update, but keeps the same canvas (only resizing when the view size changes).
    _update() {
      const map = this._map;
      if (!map || (map._animatingZoom && this._bounds)) return;
      L.Renderer.prototype._update.call(this);
      const b = this._bounds, c = this._container, size = b.getSize(), r = L.Browser.retina ? 2 : 1;
      L.DomUtil.setPosition(c, b.min);
      if (c.width !== r * size.x || c.height !== r * size.y) {
        c.width = r * size.x; c.height = r * size.y;
        c.style.width = size.x + "px"; c.style.height = size.y + "px";
      }
      const ctx = this._ctx;
      ctx.setTransform(r, 0, 0, r, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      ctx.translate(-b.min.x, -b.min.y);
      drawIcons(this);
    }
  });
  const iconLayer = new IconLayer().addTo(map);
  map.on("move zoom", scheduleDraw);
  let drawQueued = false;
  function scheduleDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => { drawQueued = false; if (!map._animatingZoom) iconLayer._update(); });
  }
  function hitAt(pt) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const [x, y, r, id] = hits[i];
      const rr = Math.max(r, 14);
      if ((pt.x - x) ** 2 + (pt.y - y) ** 2 <= rr * rr) return id;
    }
    return null;
  }
  map.on("mousemove", e => { map.getContainer().style.cursor = hitAt(e.layerPoint) ? "pointer" : ""; });

  function buildLayers() { refreshVisible(); }

  // ---------- load data ----------
  Promise.all([
    fetch("places/categories.json").then(r => r.json()),
    fetch("places/markers.json").then(r => r.json()),
    fetch("places/labels.json").then(r => r.json())
  ]).then(([cats, markers, labels]) => {
    CATS = cats; CATS.forEach(c => (catById[c.id] = c));
    MARKERS = markers;
    custom.forEach(m => MARKERS.push(Object.assign({ c: "custom", custom: true }, m)));
    MARKERS.forEach(m => (byId[m.id] = m));
    catById.custom.count = custom.length;
    if (!enabled) enabled = Object.fromEntries(CATS.map(c => [c.id, c.on]));
    CATS.forEach(c => { if (!(c.id in enabled)) enabled[c.id] = c.on; });
    buildLayers();
    buildLegend();
    buildLabels(labels);
    buildSearchIndex();
    updateStats();
    if (hashView && hashView.id && byId[hashView.id]) select(hashView.id, true);
  }).catch(err => toast("The map data didn't load. Check your connection and reopen the app."));

  // ---------- legend ----------
  const legend = $("#legend");
  function buildLegend() {
    const groups = {};
    CATS.forEach(c => (groups[c.group] = groups[c.group] || []).push(c));
    const wrap = $("#cats");
    const collapsed = new Set(store.get("collapsed", []));
    const CHEVRON = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    const CHECK = '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>';
    wrap.innerHTML = Object.entries(groups).map(([g, cs]) => `
      <div class="group${collapsed.has(g) ? " collapsed" : ""}" data-group="${esc(g)}">
        <div class="group-h">
          <button class="group-name" aria-expanded="${!collapsed.has(g)}">${CHEVRON}${esc(g)}</button>
          <button class="group-all">${cs.every(c => enabled[c.id]) ? "Hide all" : "Show all"}</button>
        </div>
        ${cs.map(c => `<button class="cat ${enabled[c.id] ? "on" : ""}" data-cat="${c.id}" aria-pressed="${!!enabled[c.id]}">
          ${blipHtml(c)}<span class="name">${esc(c.name)}</span><span class="count" data-count="${c.id}">${c.count}</span><span class="check">${CHECK}</span></button>`).join("")}
      </div>`).join("");
    wrap.onclick = e => {
      const b = e.target.closest(".cat");
      if (b) { setCat(b.dataset.cat, !enabled[b.dataset.cat]); return updateGroupButtons(); }
      const grp = e.target.closest(".group");
      if (!grp) return;
      const g = grp.dataset.group;
      if (e.target.closest(".group-name")) {
        grp.classList.toggle("collapsed");
        const now = new Set(store.get("collapsed", []));
        grp.classList.contains("collapsed") ? now.add(g) : now.delete(g);
        store.set("collapsed", [...now]);
        e.target.closest(".group-name").setAttribute("aria-expanded", !grp.classList.contains("collapsed"));
      } else if (e.target.closest(".group-all")) {
        const cs = CATS.filter(c => c.group === g);
        const turnOn = !cs.every(c => enabled[c.id]);
        cs.forEach(c => setCat(c.id, turnOn, true));
        saveEnabled(); updateGroupButtons();
      }
    };
    $("#hideFound").checked = hideFound;
    $("#showLabels").checked = showLabels;
    document.body.classList.toggle("labels-off", !showLabels);
  }
  function setCat(id, on, noSave) {
    enabled[id] = on;
    const b = $(`.cat[data-cat="${id}"]`);
    if (b) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
    refreshCat(id);
    if (!noSave) saveEnabled();
  }
  function saveEnabled() { pstore.set("enabled", enabled); }
  function updateGroupButtons() {
    document.querySelectorAll(".group").forEach(grp => {
      const cs = CATS.filter(c => c.group === grp.dataset.group);
      grp.querySelector(".group-all").textContent = cs.every(c => enabled[c.id]) ? "Hide all" : "Show all";
    });
  }
  $("#allOn").onclick = () => { CATS.forEach(c => setCat(c.id, true, true)); saveEnabled(); updateGroupButtons(); };
  $("#allOff").onclick = () => { CATS.forEach(c => setCat(c.id, false, true)); saveEnabled(); updateGroupButtons(); };
  $("#hideFound").onchange = e => { hideFound = e.target.checked; pstore.set("hideFound", hideFound); refreshAll(); };
  $("#showLabels").onchange = e => { showLabels = e.target.checked; store.set("labels", showLabels); document.body.classList.toggle("labels-off", !showLabels); };
  function toggleLegend(open) {
    open = open == null ? !legend.classList.contains("open") : open;
    legend.classList.toggle("open", open);
    $("#btnLegend").setAttribute("aria-expanded", open);
    if (open && isPhone()) closeCard();
  }
  $("#btnLegend").onclick = () => toggleLegend();
  $("#btnCloseLegend").onclick = () => toggleLegend(false);
  if (!isPhone()) toggleLegend(store.get("legendOpen", true));
  legend.addEventListener("transitionend", () => store.set("legendOpen", legend.classList.contains("open")));

  // ---------- players ----------
  function buildPlayers() {
    const profiles = store.get("profiles", [{ id: "default", name: "Player 1" }]);
    const sel = $("#player");
    sel.innerHTML = profiles.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")
      + `<option value="__new">+ Add player…</option>` + (profiles.length > 1 ? `<option value="__del">Remove this player…</option>` : "");
    sel.value = PROFILE;
    sel.onchange = () => {
      const v = sel.value;
      if (v === "__new") {
        const name = (prompt("Player name") || "").trim().slice(0, 24);
        if (!name) { sel.value = PROFILE; return; }
        const id = "p" + Date.now().toString(36);
        profiles.push({ id, name }); store.set("profiles", profiles); switchTo(id);
      } else if (v === "__del") {
        const me = profiles.find(p => p.id === PROFILE);
        if (!confirm(`Remove ${me.name} and everything they've marked on this device? This can't be undone.`)) { sel.value = PROFILE; return; }
        ["found", "custom", "enabled", "hideFound"].forEach(k => { try { localStorage.removeItem("lm." + pkey(k)); } catch (e) {} });
        const rest = profiles.filter(p => p.id !== PROFILE);
        store.set("profiles", rest); switchTo(rest[0].id);
      } else switchTo(v);
    };
  }
  function switchTo(id) { store.set("profile", id); history.replaceState(null, "", location.pathname); location.reload(); }
  buildPlayers();

  // ---------- settings ----------
  function setIconSize(k) {
    if (!SIZES[k]) k = "m";
    document.documentElement.style.setProperty("--ms", SIZES[k]);
    store.set("iconSize", k);
    if (typeof refreshVisible === "function" && MARKERS.length) refreshVisible();
    document.querySelectorAll("[data-size]").forEach(b => b.classList.toggle("on", b.dataset.size === k));
  }
  $("#settings").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.style) setStyle(b.dataset.style);
    if (b.dataset.size) setIconSize(b.dataset.size);
    if (b.id === "btnExport") exportBackup();
    if (b.id === "btnImport") $("#importFile").click();
  };
  $("#styleBtns").innerHTML = Object.entries(STYLES).map(([k, st]) => `<button data-style="${k}">${esc(st.name)}</button>`).join("");
  setStyle(store.get("style", "game"));
  setIconSize(store.get("iconSize", "m"));

  // Backup: the current player's found items, pins and filters as a file.
  function exportBackup() {
    const profiles = store.get("profiles", [{ id: "default", name: "Player 1" }]);
    const me = profiles.find(p => p.id === PROFILE) || { name: "Player" };
    const data = { app: "leonida-map", version: 1, player: me.name, saved: new Date().toISOString(),
      found: [...found], custom: pstore.get("custom", []), enabled, hideFound };
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `leonida-map-${me.name.replace(/[^\w-]+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $("#importFile").onchange = e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    f.text().then(txt => {
      const d = JSON.parse(txt);
      if (d.app !== "leonida-map" || !Array.isArray(d.found)) throw new Error("not a Leonida Map backup");
      const profiles = store.get("profiles", [{ id: "default", name: "Player 1" }]);
      const me = profiles.find(p => p.id === PROFILE) || { name: "this player" };
      if (!confirm(`Replace ${me.name}'s found items and pins with the backup from ${d.player || "another player"} (${d.found.length} found, ${(d.custom || []).length} pins)?`)) return;
      pstore.set("found", d.found.filter(x => typeof x === "string"));
      pstore.set("custom", (d.custom || []).filter(m => m && m.id && isFinite(m.x) && isFinite(m.y)));
      if (d.enabled && typeof d.enabled === "object") pstore.set("enabled", d.enabled);
      pstore.set("hideFound", !!d.hideFound);
      location.reload();
    }).catch(err => toast("Couldn't import: " + err.message));
  };

  // ---------- place labels ----------
  map.createPane("labels").style.zIndex = 650;
  map.getPane("labels").style.pointerEvents = "none";
  const labelLayer = L.layerGroup().addTo(map);
  let LABELS = [];
  function buildLabels(labels) {
    LABELS = labels.map(l => ({ l, mk: L.marker([l.y, l.x], { interactive: false, keyboard: false, pane: "labels",
      icon: L.divIcon({ className: "", iconSize: null, html: `<div class="plabel k-${l.k.replace(/\s+/g, "-")}">${esc(l.n)}</div>` }) }) }));
    updateLabels();
  }
  function labelVisible(l, z) {
    switch (l.k) {
      case "county": return z < 2.75;
      case "ocean": return z < 4;
      case "major water": case "major natural": return z >= l.z - 0.5 && z < 5;
      case "municipality": return z >= l.z - 0.5 && z >= 0.5 && z < 5.5;
      case "property": return z >= Math.max(l.z, 4.5);
      default: return z >= Math.max(l.z, 1.5);
    }
  }
  function updateLabels() {
    const z = map.getZoom();
    LABELS.forEach(({ l, mk }) => {
      const v = labelVisible(l, z);
      if (v && !labelLayer.hasLayer(mk)) labelLayer.addLayer(mk);
      else if (!v && labelLayer.hasLayer(mk)) labelLayer.removeLayer(mk);
    });
  }
  map.on("zoom", () => { if (!map._animatingZoom) updateLabels(); });
  function zoomClass() {
    const z = map.getZoom(), el = map.getContainer();
    el.classList.toggle("z-far", z < 2.5);
    el.classList.toggle("z-mid", z >= 2.5 && z < 4);
    el.style.setProperty("--zs", z < 2.5 ? 0.62 : z < 4 ? 0.8 : 1);
  }
  map.on("zoomend", () => { updateLabels(); zoomClass(); });
  zoomClass();

  // ---------- selection / info card ----------
  const card = $("#card");
  function select(id, fly) {
    const m = byId[id];
    if (!m) return;
    selectedId = id;
    if (!enabled[m.c]) setCat(m.c, true);
    if (hideFound && found.has(id)) { hideFound = false; $("#hideFound").checked = false; pstore.set("hideFound", false); refreshAll(); }
    if (fly) map.flyTo([m.y, m.x], Math.max(map.getZoom(), 5), { duration: 0.5 });
    scheduleDraw();
    renderCard(m);
    history.replaceState(null, "", "#id=" + encodeURIComponent(id));
    if (isPhone()) toggleLegend(false);
  }
  function closeCard() {
    card.hidden = true;
    selectedId = null;
    scheduleDraw();
    history.replaceState(null, "", location.pathname + location.search);
  }
  const ICON = {
    check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>',
    share: '<svg viewBox="0 0 24 24"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/></svg>',
    globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>'
  };
  const WARN = new Set(["unconfirmed", "demolished", "closed", "construction"]);
  function renderCard(m) {
    const cat = catById[m.c];
    const isFound = found.has(m.id);
    const tags = (m.g || []).map(t => `<span class="tag ${WARN.has(t) ? "warn" : ""}">${esc(t)}</span>`).join("")
      + (m.ch || []).map(c => `<span class="tag char">${esc(c)}</span>`).join("");
    const real = m.r ? `<div class="field"><div class="lbl">Real-life inspiration</div>${esc(m.r)}</div>` : "";
    const desc = m.d && !m.custom ? `<div class="field desc">${esc(m.d)}</div>` : "";
    const shot = m.s ? `<a class="shot" href="${esc(OGM_BASE + m.s)}" target="_blank" rel="noopener"><img src="${esc(OGM_BASE + m.s)}" alt="Screenshot of ${esc(m.t)}" loading="lazy" onerror="this.parentNode.remove()"></a>` : "";
    const credit = m.o ? `<div class="src">Location from <a href="https://github.com/fbritoferreira/gta6" target="_blank" rel="noopener">Open GTA 6 Map</a> (CC BY 4.0)</div>` : "";
    const SW = ["#ff2e88", "#ffb000", "#27e1c1", "#29c7ff", "#9b6bff", "#ffffff"];
    const note = m.custom ? `<div class="field"><div class="lbl">Name</div><input type="text" id="customName" value="${esc(m.t)}" maxlength="60"></div>
      <div class="field"><div class="lbl">Notes</div><textarea id="customNote" rows="3" maxlength="500" placeholder="What's here?">${esc(m.d || "")}</textarea></div>
      <div class="field"><div class="lbl">Colour</div><div class="swatches">${SW.map(c => `<button class="sw ${(m.col || catById.custom.color) === c ? "on" : ""}" data-col="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}</div></div>` : "";
    card.style.setProperty("--c", cat.color);
    const sub = [m.ty, m.a].filter(Boolean).map(esc).join(", ");
    card.innerHTML = `
      <div class="grabber" aria-hidden="true"></div>
      <div class="card-scroll">
        <div class="card-top">
          <div class="kicker">${blipHtml(cat, "mini")}${esc(cat.name)}</div>
          <h3>${esc(m.t)}</h3>
          ${sub ? `<div class="area">${sub}</div>` : ""}
          <button class="icon-btn close" aria-label="Close">${ICON.close}</button>
        </div>
        <div class="card-body">
          ${tags ? `<div class="tags">${tags}</div>` : ""}
          ${shot}${desc}${real}${note}
          <div class="actions">
            ${m.custom ? "" : `<button class="btn ${isFound ? "done" : ""}" data-act="found">${ICON.check}${isFound ? "Found" : "Mark as found"}</button>`}
            <button class="btn" data-act="share">${ICON.share}Share</button>
            ${m.ll ? `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${m.ll[0]},${m.ll[1]}">${ICON.globe}Real-life place</a>` : ""}
            ${m.custom ? `<button class="btn" data-act="delete">${ICON.trash}Delete pin</button>` : ""}
          </div>
          ${credit}
          <div class="xy">x ${Math.round(m.x)}, y ${Math.round(m.y)}</div>
        </div>
      </div>`;
    card.hidden = false;
    card.querySelector(".close").onclick = closeCard;
    card.querySelector(".actions").onclick = e => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const act = b.dataset.act;
      if (act === "found") toggleFound(m.id);
      if (act === "share") share(m);
      if (act === "delete") deleteCustom(m.id);
    };
    const nameInput = $("#customName", card);
    if (nameInput) nameInput.onchange = () => { m.t = nameInput.value.trim() || "My pin"; saveCustom(); renderCard(m); buildSearchIndex(); };
    const noteInput = $("#customNote", card);
    if (noteInput) noteInput.onchange = () => { m.d = noteInput.value.trim(); saveCustom(); buildSearchIndex(); };
    const sws = $(".swatches", card);
    if (sws) sws.onclick = e => {
      const b = e.target.closest("[data-col]"); if (!b) return;
      m.col = b.dataset.col === catById.custom.color ? undefined : b.dataset.col;
      saveCustom(); scheduleDraw();
      renderCard(m);
    };
  }
  function toggleFound(id) {
    if (found.has(id)) found.delete(id); else found.add(id);
    pstore.set("found", [...found]);
    const m = byId[id];
    scheduleDraw();
    renderCard(m);
    updateStats();
    if (hideFound && found.has(id)) { refreshCat(m.c); toast("Marked as found and hidden"); }
  }
  function share(m) {
    const url = location.origin + location.pathname + "#id=" + encodeURIComponent(m.id);
    if (navigator.share) navigator.share({ title: m.t, text: `${m.t}${m.a ? " — " + m.a : ""}`, url }).catch(() => {});
    else navigator.clipboard.writeText(url).then(() => toast("Link copied"), () => toast(url));
  }

  // ---------- custom markers ----------
  function saveCustom() {
    custom = MARKERS.filter(m => m.custom).map(({ id, t, x, y, d, col }) => ({ id, t, x, y, d, col }));
    pstore.set("custom", custom);
    catById.custom.count = custom.length;
    const cnt = $('[data-count="custom"]'); if (cnt) cnt.textContent = custom.length;
    const gh = $('.group-h[data-group="Mine"] span:last-child'); if (gh) gh.textContent = custom.length;
  }
  function addCustom(latlng) {
    const m = { id: "U" + Date.now().toString(36), t: "My pin", a: "", x: +latlng.lng.toFixed(1), y: +latlng.lat.toFixed(1), c: "custom", custom: true };
    MARKERS.push(m); byId[m.id] = m;
    saveCustom();
    if (!enabled.custom) setCat("custom", true); else refreshCat("custom");
    select(m.id);
    setTimeout(() => { const i = $("#customName"); if (i) { i.focus(); i.select(); } }, 50);
  }
  function deleteCustom(id) {
    MARKERS = MARKERS.filter(m => m.id !== id); delete byId[id];
    saveCustom(); closeCard(); buildSearchIndex(); refreshVisible();
  }
  $("#btnAdd").onclick = () => addCustom(map.getCenter());
  map.on("contextmenu", e => addCustom(e.latlng));

  // ---------- search ----------
  let INDEX = [];
  function norm(s) { return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function buildSearchIndex() {
    INDEX = MARKERS.map(m => ({ m, t: norm(m.t), a: norm(m.a), r: norm(m.r) + " " + norm(m.d), c: norm(catById[m.c].name) }));
  }
  const q = $("#q"), results = $("#results");
  let active = -1, current = [];
  function runSearch() {
    const s = norm(q.value.trim());
    if (s.length < 2) { results.hidden = true; return; }
    const words = s.split(/\s+/);
    const scored = [];
    for (const e of INDEX) {
      const hay = e.t + " " + e.a + " " + e.c + " " + e.r;
      if (!words.every(w => hay.includes(w))) continue;
      let sc = 0;
      if (e.t.startsWith(s)) sc += 100; else if (e.t.includes(s)) sc += 60;
      if (e.c.includes(s)) sc += 40;
      if (e.a.includes(s)) sc += 20;
      if (e.m.c !== "building") sc += 15;
      if (e.m.t === "Unnamed building") sc -= 30;
      scored.push([sc, e.m]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    current = scored.slice(0, 40).map(x => x[1]);
    active = -1;
    results.innerHTML = current.length ? current.map((m, i) => `<li role="option" data-i="${i}">${blipHtml(catById[m.c], "mini")}<div><div class="r-t">${esc(m.t)}</div><div class="r-a">${esc(m.a || catById[m.c].name)}</div></div></li>`).join("")
      : `<li class="empty">No places match “${esc(q.value)}”</li>`;
    results.hidden = false;
  }
  q.addEventListener("input", runSearch);
  q.addEventListener("focus", runSearch);
  q.addEventListener("keydown", e => {
    const items = results.querySelectorAll("li[data-i]");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = Math.max(0, Math.min(items.length - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
      items.forEach((li, i) => li.setAttribute("aria-selected", i === active));
      if (items[active]) items[active].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      const m = current[active >= 0 ? active : 0];
      if (m) pick(m);
    } else if (e.key === "Escape") { results.hidden = true; q.blur(); }
  });
  results.addEventListener("click", e => { const li = e.target.closest("li[data-i]"); if (li) pick(current[+li.dataset.i]); });
  document.addEventListener("click", e => { if (!e.target.closest(".search")) results.hidden = true; });
  function pick(m) { results.hidden = true; q.blur(); select(m.id, true); }

  // ---------- HUD ----------
  const coords = $("#coords");
  const showXY = ll => (coords.textContent = `x ${Math.round(ll.lng)}, y ${Math.round(ll.lat)}`);
  map.on("mousemove", e => showXY(e.latlng));
  map.on("mouseout", () => (coords.textContent = ""));
  function updateCatProgress() {
    const done = {};
    found.forEach(id => { const m = byId[id]; if (m) done[m.c] = (done[m.c] || 0) + 1; });
    CATS.forEach(c => {
      const el = $(`[data-count="${c.id}"]`);
      if (el && c.id !== "custom") el.textContent = done[c.id] ? `${done[c.id]} of ${c.count}` : c.count;
      if (el) el.classList.toggle("progress-n", !!done[c.id]);
    });
  }
  function updateStats() {
    updateCatProgress();
    const total = MARKERS.filter(m => !m.custom && catById[m.c].group !== "Buildings").length;
    const n = [...found].filter(id => byId[id] && catById[byId[id].c].group !== "Buildings").length;
    $("#stats").textContent = n ? `${n.toLocaleString()} of ${total.toLocaleString()} found` : "";
  }
  map.on("moveend", () => { const c = map.getCenter(); store.set("view", { x: c.lng, y: c.lat, z: map.getZoom() }); });
  map.on("click", e => {
    const id = hitAt(e.layerPoint);
    if (id) select(id);
    else if (!card.hidden) closeCard();
  });
  $("#btnHome").onclick = () => map.flyToBounds(LEONIDA, { duration: 0.5 });

  function parseHash() {
    const h = location.hash.slice(1);
    if (!h) return null;
    if (h.startsWith("id=")) return { id: decodeURIComponent(h.slice(3)) };
    const p = h.split(",").map(Number);
    return p.length === 3 && p.every(isFinite) ? { x: p[0], y: p[1], z: p[2] } : null;
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }
  document.addEventListener("keydown", e => {
    if (e.target.matches("input")) return;
    if (e.key === "Escape") closeCard();
    if (e.key === "/" ) { e.preventDefault(); q.focus(); }
    if (e.key === "l" || e.key === "L") toggleLegend();
  });

  // ---------- PWA ----------
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
