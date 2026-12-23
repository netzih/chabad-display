#!/usr/bin/env bash
# Package the Roku channel and (optionally) sideload it.
#   ./build.sh                                   → dist/roku-community-display.zip
#   DISPLAY_URL=https://tv.example.org/ ./build.sh   (pre-fills one organization; otherwise the channel asks on first launch)
#   ROKU_IP=10.0.0.50 ROKU_PASS=secret ./build.sh               (also installs it on the Roku)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
OUT="$REPO/dist/roku-community-display.zip"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

cp -R "$HERE/manifest" "$HERE/source" "$HERE/components" "$HERE/images" "$HERE/fonts" "$STAGE/"
if [[ -n "${DISPLAY_URL:-}" ]]; then
  # Replace the display_url line in the staged manifest only.
  awk -v u="$DISPLAY_URL" 'BEGIN{FS=OFS="="} /^display_url=/{print "display_url=" u; next} {print}' \
    "$HERE/manifest" > "$STAGE/manifest"
fi
find "$STAGE" -name '.DS_Store' -delete

mkdir -p "$REPO/dist"
rm -f "$OUT"
(cd "$STAGE" && zip -qr -9 "$OUT" manifest source components images fonts)
echo "Built $OUT ($(du -h "$OUT" | cut -f1))"
grep '^display_url=' "$STAGE/manifest" | sed 's/^display_url=$/display_url= (asks on first launch)/'

if [[ -n "${ROKU_IP:-}" && -n "${ROKU_PASS:-}" ]]; then
  echo "Sideloading to $ROKU_IP …"
  curl -sS --fail --digest -u "rokudev:$ROKU_PASS" \
    --form-string "mysubmit=Install" -F "archive=@$OUT" \
    "http://$ROKU_IP/plugin_install" | sed -n 's/.*<font color="red">\(.*\)<\/font>.*/\1/p'
  echo "Done. The channel opens on the TV automatically."
fi
