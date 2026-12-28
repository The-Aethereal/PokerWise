# Progress

**Phase 2 (Engine and real-cards mode on one phone): finished and live.** Next is phase 3, when Suryansh starts it.

## Works
- Google sign-in for IITR accounts only, profile, five themes, English language file, privacy page
- Betting engine: blinds, antes, raises, all-ins, side pots, odd chips, rebuys, sitting out, joining late
- The questions that choose a mode. Only "Real cards, one phone" can be played so far; the others say they are coming
- One-phone game: pick and order players, enter every action, award or chop each pot, undo up to 10 steps, change blinds, add players, game log, final result
- Games are saved on the server after every tap. Any seated player can move the game to their own phone

## Unfinished
- Results are stored but not yet in a ledger (phase 3)
- Other players see the table as it was when they last looked; live updates come in phase 4
- Leaving for good mid-game, kicking and other votes (phase 4). Until then, "Sit out" keeps the player's chips frozen until the end

## Known problems
- `npm audit` reports warnings in development tools, inside the Cloudflare test runner. That runner has been renamed to `@cloudflare/vitest-plugin`, so moving to it should clear them
- For a minute or so after a deploy, some visitors can get a blank page until they reload
- Not yet tried on real phones, and no signed-in game has been played on the live site yet

## Commands
- Run: `npm run dev`
- Test: `npm run typecheck`, `npm test`, `npm run test:browser`
- Deploy: `npm run deploy`
- See sign-in results on the live site: `npx wrangler tail`
