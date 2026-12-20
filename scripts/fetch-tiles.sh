#!/usr/bin/env bash
# Downloads the GTADB in-game style GTA VI map tiles (zoom 0–6) for self-hosting.
# Tiles: GTADB.ORG and contributors, CC BY 4.0 (map artwork © Rockstar Games).
# On the server it's run by setup.sh, or by hand:  sudo bash /srv/deploy/gta6/scripts/fetch-tiles.sh
# They go in /srv/gta6/data/tiles, which auto-deploy never touches. Re-run any time to refresh them.
set -euo pipefail
DEST="${1:-/srv/gta6/data/tiles}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Fetching the GTADB tile list…"
git clone --depth 1 --filter=blob:none --no-checkout --quiet https://github.com/rolux/gtadb.org.git "$WORK/gtadb"
cd "$WORK/gtadb"
git sparse-checkout init --no-cone
echo "/maps/tiles/6/day/" > .git/info/sparse-checkout
echo "Downloading the map tiles. This can take 10–30 minutes; leave it running…"
git -c gc.auto=0 checkout --quiet HEAD
cd /

mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST.new" && mv "$WORK/gtadb/maps/tiles/6/day" "$DEST.new"
rm -rf "$DEST" && mv "$DEST.new" "$DEST"
chmod -R a+rX "$DEST"
echo "Done: $(find "$DEST" -name '*.jpg' | wc -l) tiles ($(du -sh "$DEST" | cut -f1)) in $DEST"
