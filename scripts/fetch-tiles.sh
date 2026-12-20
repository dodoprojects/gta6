#!/usr/bin/env bash
# Downloads map tiles for self-hosting. They go in /srv/gta6/data, which auto-deploy never touches.
#   sudo bash /srv/deploy/gta6/scripts/fetch-tiles.sh          in-game style (GTADB.ORG, CC BY 4.0; artwork © Rockstar Games)
#   sudo bash /srv/deploy/gta6/scripts/fetch-tiles.sh night    night style (Open GTA 6 Map, CC BY 4.0)
# Each is a few hundred MB and takes 10–30 minutes. Re-run any time to refresh. Until a style is
# downloaded, the app loads its tiles from the original site instead.
set -euo pipefail
STYLE="${1:-game}"
case "$STYLE" in
  game)  REPO=https://github.com/rolux/gtadb.org.git; SRC=maps/tiles/6/day; DEST="${2:-/srv/gta6/data/tiles}" ;;
  night) REPO=https://github.com/fbritoferreira/gta6.git; SRC=public/tiles/night; DEST="${2:-/srv/gta6/data/tiles-night}" ;;
  *) echo "Usage: fetch-tiles.sh [game|night] [destination]"; exit 1 ;;
esac
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Fetching the $STYLE tile list…"
git clone --depth 1 --filter=blob:none --no-checkout --quiet "$REPO" "$WORK/src"
cd "$WORK/src"
git sparse-checkout init --no-cone
echo "/$SRC/" > .git/info/sparse-checkout
echo "Downloading the $STYLE tiles. This can take 10–30 minutes; leave it running…"
git -c gc.auto=0 checkout --quiet HEAD
cd /

mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST.new" && mv "$WORK/src/$SRC" "$DEST.new"
rm -rf "$DEST" && mv "$DEST.new" "$DEST"
chmod -R a+rX "$DEST"
echo "Done: $(find "$DEST" -type f | wc -l) tiles ($(du -sh "$DEST" | cut -f1)) in $DEST"
