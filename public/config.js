// Edit these to suit your server.
window.LEONIDA_CONFIG = {
  maxZoom: 8,  // how far you can zoom in (beyond a style's own detail = upscaled)
  styles: {
    // In-game look. Self-hosted after scripts/fetch-tiles.sh; falls back to GTADB's tile server.
    game: {
      name: "In-game",
      url: "tiles/{z}/{z},{y},{x}.jpg",
      fallback: "https://maps.gtadb.org/tiles/6/day/{z}/{z},{y},{x}.jpg",
      maxNativeZoom: 6,
      background: "#2f90b0",
      backdrop: { url: "img/overview-game.jpg", bounds: [[-10240, -12288], [12288, 6144]] }
    },
    // Night map from Open GTA 6 Map (CC BY 4.0). Self-hosted after scripts/fetch-tiles.sh night;
    // until then it loads from the project's own site, which invites reuse.
    night: {
      name: "Night",
      url: "tiles-night/{z}/{z},{y},{x}.webp",
      fallback: "https://gta6.fbritoferreira.com/tiles/night/{z}/{z},{y},{x}.webp",
      maxNativeZoom: 5,
      background: "#09182c",
      backdrop: { url: "img/overview-night.jpg", bounds: [[-10240, -12288], [12288, 10240]] }
    }
  }
};
