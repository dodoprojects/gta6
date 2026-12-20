#!/usr/bin/env bash
# Rebuilds public/places/*.json from the latest data:
#   - GTADB (places, shops, labels): https://github.com/rolux/gtadb.org
#   - Open GTA 6 Map (collectibles, activities, crime, secrets): https://github.com/fbritoferreira/gta6
# Both CC BY 4.0. Needs git + python3. Run from the repo root:  bash scripts/update-data.sh
# Then bump VERSION in public/sw.js, commit and push.
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
sparse() {  # url dir paths...
  local url="$1" dir="$2"; shift 2
  git clone --depth 1 --filter=blob:none --no-checkout --quiet "$url" "$dir"
  ( cd "$dir" && git sparse-checkout init --no-cone && printf '%s\n' "$@" > .git/info/sparse-checkout && git -c gc.auto=0 checkout --quiet HEAD )
}
sparse https://github.com/rolux/gtadb.org.git "$WORK/gtadb" /map/data/6/ /leonida/data/place-labels.json
sparse https://github.com/fbritoferreira/gta6.git "$WORK/ogm" /public/data/locations.json /public/data/categories.json
python3 scripts/build_data.py "$WORK/gtadb" public --ogm "$WORK/ogm"
echo "Updated public/places. Bump VERSION in public/sw.js so installed copies refresh."
