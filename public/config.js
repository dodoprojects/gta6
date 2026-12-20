// Edit these to suit your server.
window.LEONIDA_CONFIG = {
  // Self-hosted tiles (run scripts/fetch-tiles.sh once on the server to fill app/tiles/).
  tileUrl: "tiles/{z}/{z},{y},{x}.jpg",
  // Used only for tiles that fail to load locally. Set to "" to never hotlink GTADB's tile server.
  fallbackTileUrl: "https://maps.gtadb.org/tiles/6/day/{z}/{z},{y},{x}.jpg",
  maxNativeZoom: 6,  // highest zoom level the tiles exist at
  maxZoom: 8         // how far you can zoom in (beyond native = upscaled)
};
