#!/usr/bin/env bash
# Starts the site for browser tests, always with a new, empty local database.
set -euo pipefail
cd "$(dirname "$0")/.."
data=.wrangler/browser-tests-$1
rm -rf "$data"
mkdir -p "$data"
# Two servers start together and share one build. Building again would empty the folder the first one is serving.
(
  flock 9
  if [ ! -f dist/index.html ] || [ -n "$(find src public index.html vite.config.ts package.json -newer dist/index.html -type f 2>/dev/null | head -1)" ]; then npm run build; fi
) 9>.wrangler/build.lock
npx wrangler d1 migrations apply DB --local --persist-to "$data"
exec npx wrangler dev --define __TEST_LOGIN__:true --var ADMIN_ID:test-player-1 --persist-to "$data" --port "$1"
