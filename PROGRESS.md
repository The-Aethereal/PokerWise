# Progress

**All eight phases are built.** What remains is trying it on real phones and having the translations read by native speakers.

## Works
- Google sign-in for IITR accounts only, profile, five themes, privacy page
- Betting engine and the one-phone game with real cards, saved after every tap
- Real cards with everyone on their own phone: join by link, code or QR, live updates, reconnecting, votes, nudges, host change, pause, spectators and chat
- Online tables and table screens, where the app deals: sealed decks checked by every phone, showdowns, win chances
- Welcome cards, practice hand, rules, rankings, glossary, fairness page, replays, statistics, leaders and awards
- Tournaments, straddles, bomb pots, the 7-2 bounty, running it twice, rabbit hunts, throws, pictures, card backs and sounds
- Ledger: semesters, balances, who owes whom in two views, the games behind every number, My games, CSV
- Ledger-only games, typed in by one of the players. The form is kept on the device until saved
- Objections, corrections that everyone affected agrees to, and a public list of every entry
- Tamper check in every browser, and comparison with the code on a shared image
- Admin page: start and close semesters, choose the backup admin
- Result image to share, download or copy
- Ten more languages: Hindi, Gujarati, Marathi, Bengali, Punjabi, Haryanvi, French, Spanish, Swahili and Japanese
- Voice chat at online tables

## Still weak or unchecked
- **Real phones:** never tried. Check that the screen stays awake, sounds, buzzing, sharing to WhatsApp, scanning codes and voice chat
- **Translations** are by machine. Haryanvi was adapted from the Hindi by rules and needs the most work
- **Voice chat** needs a direct connection between phones. Campus Wi-Fi may block it, and then only a TURN relay helps (README)
- The whole ledger is loaded each time. Fine for years of normal use, but fetching only new entries would be kinder to the free limits
- A finished table that could not be recorded is only retried when someone from it opens PokerWise, and until then it keeps the semester from closing
- For a minute or so after a deploy, some visitors can get a blank page or a page that asks to be reloaded
- There is no button to delete an account. It is done by hand, and names in ledger entries stay

## Commands
- Run: `npm run dev` (test player 1 is the admin)
- Test: `npm run typecheck`, `npm test`, `npm run test:browser`
- Deploy: `npm run deploy`
- See sign-in results on the live site: `npx wrangler tail`
