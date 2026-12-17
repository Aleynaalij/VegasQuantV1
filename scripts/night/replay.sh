#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -n "${VERCEL:-}" ]]; then exit 1; fi
if [[ ! -d node_modules/tsx ]]; then npm ci --no-audit --no-fund; fi
if [[ "${1:-}" == --trial ]]; then
  bash scripts/night/replay.sh --observe
  node --import tsx --test tests/night-trial.test.ts
  exec node --import tsx scripts/night/trial-replay.ts
fi
if [[ "${1:-}" == --observe ]]; then
  node --import tsx --test tests/night-{shift,evidence,window}.test.ts
  exec node --import tsx scripts/night/window-replay.ts
fi
if [[ "${1:-}" == --history ]]; then
  exec node --import tsx -e 'console.log(JSON.stringify(require("./scripts/night/history.ts").historicalBrief(),null,2))'
fi
if [[ "${1:-}" == --interactive ]]; then
  exec node --import tsx scripts/night/start.mjs
fi
if [[ ! -d node_modules/playwright ]]; then
  npm install --no-save --no-audit --no-fund playwright@1.56.1
fi
if [[ -z "${PLAYWRIGHT_EXECUTABLE:-}" && ! -x /usr/lib/chromium/chromium && ! -x /usr/bin/google-chrome ]]; then
  node_modules/.bin/playwright install chromium
fi
node --import tsx --test tests/night-shift.test.ts tests/night-evidence.test.ts
exec node --import tsx scripts/night/start.mjs --accept
