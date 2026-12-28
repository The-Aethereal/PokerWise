# Progress

**Phase 1 (Foundation): finished and live.** Next is phase 2, when Suryansh starts it.

## Works
- Google sign-in for IITR accounts, with a friendly refusal for everyone else
- Profile: fixed real name, optional nickname, theme and language, saved to the account
- App shell with Play, Ledger and You, at 360 px and 1440 px
- A public privacy page at `/privacy`, which Google needs before the app can be published
- Five themes, English language file, installable from the browser

## Checked on the live site
- An IITR account signs in, and its `hd` claim passes the check in the brief. A Gmail account is refused and nothing is stored for it.
- All five themes load at 360 px and 1440 px.

## Known problems
- `npm audit` reports warnings in development tools (`sharp` and `undici`, inside the Cloudflare test runner).
- Not yet tried on real phones.

## Commands
- Run: `npm run dev`
- Test: `npm run typecheck`, `npm test`, `npm run test:browser`
- Deploy: `npm run deploy`
- See sign-in results on the live site: `npx wrangler tail`
