#!/bin/sh
# Rebuilds the demo remaster in both repositories. Needs Python with playwright, opencv-python and cairocffi.
# It only overwrites files; the check at the end names any leftovers.
set -e; cd "$(dirname "$0")/.."; T=$(mktemp -d); PACKS="${PACKS:-../remasters-packs}"; D=packs/dragons-castle/candlelight
python3 tools/demo_pack.py kit "$T/kit"; python3 tools/paint_demo.py "$T/kit" "$T/art"; python3 tools/demo_pack.py pack "$T/art" "$T/pack.zip"
unzip -qo "$T/pack.zip" -d "$PACKS/$D"; cp app/hd/pack.js "$PACKS/scripts/lib/hd/pack.js"
mkdir -p "demo/packs/$D"; cp -r "$PACKS/$D/." "demo/packs/$D/"
cd "$PACKS"; node scripts/index.mjs; cp index.json "$OLDPWD/demo/packs/"; node scripts/check.mjs
