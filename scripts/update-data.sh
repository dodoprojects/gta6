#!/usr/bin/env bash
# Rebuilds public/places/*.json from the latest GTADB landmark data (new locations get mapped all the time).
# Needs git + python3. Run from the repo root:  bash scripts/update-data.sh   then commit the changed public/places files.
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git clone --depth 1 --filter=blob:none --no-checkout --quiet https://github.com/rolux/gtadb.org.git "$WORK/gtadb"
( cd "$WORK/gtadb" && git sparse-checkout init --no-cone \
  && printf '/map/data/6/\n/leonida/data/place-labels.json\n' > .git/info/sparse-checkout \
  && git -c gc.auto=0 checkout --quiet HEAD )
python3 scripts/build_data.py "$WORK/gtadb" public
echo "Updated public/places. Bump VERSION in public/sw.js so installed copies refresh."
