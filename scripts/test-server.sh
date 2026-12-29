#!/usr/bin/env bash
# Starts the site for browser tests, always with a new, empty local database.
set -euo pipefail
cd "$(dirname "$0")/.."
data=.wrangler/browser-tests-$1
rm -rf "$data"
mkdir -p "$data"
flock .wrangler/build.lock npm run build # two servers start together
npx wrangler d1 migrations apply DB --local --persist-to "$data"
exec npx wrangler dev --define __TEST_LOGIN__:true --var ADMIN_ID:test-player-1 --persist-to "$data" --port "$1"
