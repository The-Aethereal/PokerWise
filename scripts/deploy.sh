#!/usr/bin/env bash
# Puts the current commit on the live site. Run: npm run deploy
set -euo pipefail
cd "$(dirname "$0")/.."

if ! grep -q '"database_id"' wrangler.jsonc; then
  echo "wrangler.jsonc has no database_id yet. Follow 'First deployment' in README.md."
  exit 1
fi
# The site shows the commit it was built from, so that commit must hold everything being deployed.
if [ -n "$(git status --porcelain)" ]; then
  echo "There are uncommitted changes. Commit them first."
  exit 1
fi

npm run build
npm run typecheck
npm test # includes the proof that the fake-player login is not in the build
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
