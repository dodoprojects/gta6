# Leonida Map

An unofficial, GTA-styled interactive map of Leonida / Vice City (GTA VI), as an installable PWA.
Runs like the other dodoprojects apps: a dependency-free Node server on port 3010 behind Caddy,
with auto-deploy from `main` (see `server/autodeploy.sh`).

- `public/` the app (HTML/JS/CSS, data, icons)
- `server.js` serves `public/` and the map tiles from `/srv/gta6/data/tiles`
- `gta6.service` the systemd unit (user `gta6app`, port 3010)
- `server/` auto-deploy + one-time setup (same as gym/life/nyk, plus `gta6`)
- `scripts/fetch-tiles.sh` downloads the map tiles (run by setup the first time)
- `scripts/update-data.sh` rebuilds `public/places` from the latest GTADB places and Open GTA 6 Map collectibles

## Server setup (one-off)

```
# 1. Caddy + a read-only deploy key
sudo tee -a /etc/caddy/Caddyfile > /dev/null <<'EOF'

gta6.dodoprojects.co.uk {
    encode gzip
    reverse_proxy 127.0.0.1:3010
}
EOF
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
sudo ssh-keygen -t ed25519 -N "" -C "dodoprojects server: gta6" -f /root/.ssh/deploy_gta6
sudo cat /root/.ssh/deploy_gta6.pub
# add that key on GitHub: dodoprojects/gta6 > Settings > Deploy keys (read-only)

# 2. Clone and set up (downloads the tiles the first time, 10–30 min)
sudo mkdir -p /srv/deploy
sudo GIT_SSH_COMMAND='ssh -i /root/.ssh/deploy_gta6 -o IdentitiesOnly=yes' git clone git@github.com:dodoprojects/gta6.git /srv/deploy/gta6
sudo bash /srv/deploy/gta6/server/setup.sh gta6
```

Check: `systemctl is-active gta6` then open https://gta6.dodoprojects.co.uk

If the tile download is interrupted, re-run `sudo bash /srv/deploy/gta6/scripts/fetch-tiles.sh`.
Optional: self-host the Night map style too with `sudo bash /srv/deploy/gta6/scripts/fetch-tiles.sh night`
(until then it loads from Open GTA 6 Map's site).
Until the tiles are there, missing tiles load from GTADB's own server (turn off in `public/config.js`).

## Updating locations

`bash scripts/update-data.sh`, then bump `VERSION` in `public/sw.js`, commit and push to main.

## Credits & licences

- Map tiles and place data © GTADB.ORG and contributors (https://gtadb.org), CC BY 4.0 (see GTADB-LICENSE-DATA.txt). Map artwork © Rockstar Games.
- Collectibles, activities, crime and secrets: Map data from Open GTA 6 Map (fbritoferreira, https://github.com/fbritoferreira/gta6), CC BY 4.0. Coordinates converted to GTADB's grid and categories renamed; screenshots load from their site. The Night map style is their tile set.
- Game map icons in `public/blips/`: © Rockstar Games, supplied by the site owner for personal use; keep this site private.
- Other icons: Game-icons.net by Lorc, Delapouite and contributors (https://game-icons.net), CC BY 3.0, recoloured and outlined. Leaflet (BSD-2), Leaflet.markercluster (MIT). Fonts: Anton, Inter (SIL OFL).
- Unofficial fan project, not affiliated with Rockstar Games or Take-Two.
