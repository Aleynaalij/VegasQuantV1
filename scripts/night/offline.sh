# Source after dependencies and browser installation in synthetic smoke steps.
export NODE_OPTIONS="--require=$PWD/scripts/night/local.cjs"
export NIGHT_BROWSER="${PLAYWRIGHT_EXECUTABLE:-$(node -p 'require("playwright").chromium.executablePath()')}"
wrapper=$(mktemp)
cat >"$wrapper" <<'BROWSER'
#!/bin/sh
exec "$NIGHT_BROWSER" --disable-background-networking \
  --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost" \
  --proxy-server=http://127.0.0.1:1 --proxy-bypass-list="127.0.0.1;localhost" "$@"
BROWSER
chmod 700 "$wrapper"
export CHROMIUM_PATH="$wrapper" PLAYWRIGHT_EXECUTABLE="$wrapper"
