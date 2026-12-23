#!/usr/bin/env bash
# Build the TV apps that wrap the hosted display page.
#   tools/build-tv-apps.sh                          → generic apps: each TV asks for its display's address on first launch
#   tools/build-tv-apps.sh https://tv.example.org/  → apps pre-filled for one organization (can still be changed on the TV)
# Output goes to dist/. Each piece is skipped with a note if its toolchain is missing.
set -euo pipefail
URL="${1:-}"
case "$URL" in ""|*/) ;; *) URL="$URL/";; esac
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
rm -rf "$DIST/webos" "$DIST/tizen"
mkdir -p "$DIST"

# A copy of the display page inside each app, shown on the saved data when the server is down.
copy_display() { # $1 = dest dir
  rm -rf "$1"; mkdir -p "$1/img"
  cp -R "$ROOT/web/index.html" "$ROOT/web/app.js" "$ROOT/web/style.css" "$ROOT/web/fonts" "$1/"
  cp "$ROOT/web/img/icon-192.png" "$1/img/"
}

shell_into() { # $1 = dest dir, $2 = extra <script> tags for <head>
  mkdir -p "$1"
  cp "$ROOT/platforms/shell/shell.js" "$1/"
  python3 - "$ROOT/platforms/shell/index.html" "$1/index.html" "$2" <<'PY'
import sys
src, dst, extra = sys.argv[1:4]
open(dst, 'w').write(open(src).read().replace('<!--PLATFORM_SCRIPTS-->', extra))
PY
  copy_display "$1/display"
  printf 'window.DISPLAY_URL = %s;\n' "$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$URL")" > "$1/config.js"
}

echo "== LG webOS"
shell_into "$DIST/webos/app" ""
cp "$ROOT"/platforms/webos/{appinfo.json,icon.png,largeIcon.png,splash.png} "$DIST/webos/app/"
if npx -y -p @webos-tools/cli ares-package --version >/dev/null 2>&1; then
  npx -y -p @webos-tools/cli ares-package -o "$DIST/webos" "$DIST/webos/app"
  ls "$DIST"/webos/*.ipk
else
  echo "   ares-package unavailable; unpacked app is in dist/webos/app"
fi

echo "== Samsung Tizen"
shell_into "$DIST/tizen/app" '<script src="$WEBAPIS/webapis/webapis.js"></script>'
cp "$ROOT"/platforms/tizen/{config.xml,icon.png} "$DIST/tizen/app/"
if command -v tizen >/dev/null 2>&1; then
  ( cd "$DIST/tizen/app" && tizen package -t wgt -s "${TIZEN_PROFILE:-ChabadDisplay}" -o "$DIST/tizen" -- . )
  ls "$DIST"/tizen/*.wgt
else
  echo "   Tizen Studio CLI not found; unpacked app is in dist/tizen/app (see platforms/tizen/README.md)"
fi

echo "== Android TV / Google TV / Fire TV"
if [ -d "/Applications/Android Studio.app" ]; then
  export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
  ( cd "$ROOT/platforms/android" && ./gradlew -q assembleRelease -PdisplayUrl="$URL" )
  cp "$ROOT/platforms/android/app/build/outputs/apk/release/app-release.apk" "$DIST/community-display-android.apk"
  ls -la "$DIST/community-display-android.apk"
else
  echo "   Android Studio not found; skipped"
fi

echo "== Roku"
if [ -x "$ROOT/platforms/roku/build.sh" ]; then
  DISPLAY_URL="$URL" "$ROOT/platforms/roku/build.sh" || echo "   roku build failed"
fi
