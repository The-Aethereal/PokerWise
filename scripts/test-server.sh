#!/usr/bin/env bash
# Starts the site for browser tests, always with a new, empty local database.
set -euo pipefail
cd "$(dirname "$0")/.."
data=.wrangler/browser-tests
rm -rf "$data"
npm run build
npx wrangler d1 migrations apply DB --local --persist-to "$data"
exec npx wrangler dev --define __TEST_LOGIN__:true --persist-to "$data" --port "$1"
