# Progress

**Phase 1 (Foundation): deployed, waiting for Google sign-in to be connected.** Next: README.md, "First deployment", from step 4.

## Works
- Google sign-in for IITR accounts, with a friendly refusal for everyone else (tested against a stand-in for Google)
- Profile: fixed real name, optional nickname, theme and language, saved to the account
- App shell with Play, Ledger and You, at 360 px and 1440 px
- A public privacy page at `/privacy`, which Google needs before the app can be published
- Five themes, English language file, installable from the browser

## Unfinished in this phase
- Google client, secrets, test users, Branding and Publish app
- A real IITR login, a real Gmail refusal, and a check of the `hd` value IITR accounts send. If it is missing or different, ask Suryansh; do not loosen the check.

## Known problems
- None that block use.

## Commands
- Run: `npm run dev`
- Test: `npm run typecheck`, `npm test`, `npm run test:browser`
- Deploy: `npm run deploy`
- See sign-in results on the live site: `npx wrangler tail`
