# PokerWise: build brief

PokerWise is a free website for a group of 50–60 IIT Roorkee students who play No-Limit Texas Hold'em together, usually 5–6 at a time and mostly in the same room. It runs the game, or whichever part of the game they lack equipment for, and keeps a shared chip ledger for the whole semester.

**What success looks like**
1. Someone who has never played poker can join and finish a night without asking a friend what a button does.
2. Every chip is accounted for. Pots, side pots and the ledger always add up exactly.
3. Any player can check that nobody, including the site's owner, steered the cards or changed the ledger.
4. It feels great on a phone held in one hand, and on a laptop used as the table.

Build it in the phases in section 13, one at a time. Where this brief is silent, choose sensibly, record the choice in `DECISIONS.md` and carry on.

---

## 1. Fixed rules

- **Chips only.** All amounts are whole chips. Never show a currency symbol. There are no payments, deposits, cash-outs, "mark as paid" or "settle up" features. Do not add money or gambling notices to the interface.
- **No bots and no guests.** Every player is a verified student.
- **Free hosting only.** Nothing may need a paid plan, a custom domain or a card on file.
- **The server decides everything.** Browsers send intentions; the server validates them and sends each device only what it may see.
- **No hidden powers.** Every host or admin action appears in a public log.
- **Out of scope for now:** Omaha, Short Deck, AI coaching, native apps. Keep the rules module separate enough that a variant can be added later.

## 2. Accounts

- "Sign in with Google" only.
- On the server, verify the ID token's signature, `aud`, `iss`, `exp` and `email_verified`. Then require **both**:
  - the email's domain ends in `.iitr.ac.in` (for example `ee.iitr.ac.in`, `cs.iitr.ac.in`). Compare the parsed domain, never a loose text match, and do not limit the length of the department part;
  - the `hd` claim is present and is `iitr.ac.in` or ends in `.iitr.ac.in`. Google says to use `hd`, not the email text, to restrict access to an organisation. On the first real login, check which `hd` value IITR accounts send. If it is missing or different, stop and ask Suryansh rather than loosening the check.
- Identify users by Google's `sub`, not by email.
- The real name comes from Google, cannot be edited and is always visible. A nickname is optional and shown beside it.
- A rejected email gets a friendly message explaining that an IITR Google account is needed.
- Any IITR student may sign in. There is no approval step.
- Local tests need fake players. Put that login behind a build-time flag, and add a test proving the production build does not contain it.

## 3. Choosing a mode

Creating a game starts with illustrated questions, one per screen:

1. "Are you all in the same place?"
2. If yes: "What do you have?" with Cards and Chips as two toggles.
3. If they have no cards: "Is there a laptop or TV for the table?"
4. If they have cards but no chips: "One phone runs everything" (default) or "Everyone uses their own phone".

| Situation | Mode |
|---|---|
| Different places | **Online**: full table on every device |
| Together, no cards, with laptop | **Table screen**: laptop shows the table, phones show private cards and actions |
| Together, no cards, no laptop | **Online** mode, with voice chat off |
| Together, cards, no chips | **Real cards**: the app is the chips |
| Together, cards and chips | **Ledger only** |

If they have chips but no cards, use a no-cards mode and explain that the app will count the chips as well.

Joining is by link, 6-character code or QR code. Several games may run at once, but a player can be seated at only one.

### 3.1 Online
Each device shows the seats, stacks, blinds, dealer button, board, pots, current bet, whose turn it is and the player's own cards.

### 3.2 Table screen
- The laptop opens "Use this screen as the table" and shows a QR code. Scanning it links the screen to the game.
- The table screen receives **public information only**. Hidden cards must never reach it.
- Phones show the player's cards face down with hold-to-peek, the action buttons, their stack and the pot.
- Show or muck is offered on the phone after a hand.

### 3.3 Real cards
- The app tracks stacks, blinds, turns, bets, streets and side pots. It tells people what to do with the physical cards ("Deal 3 cards face up").
- **One phone runs everything:** the operator picks players from signed-up members, arranges them in seat order and enters each action. At showdown the operator taps the winner.
- **Own phones:** each player acts on their own phone. At showdown the players still in the hand each tap the winner. If their choices differ, show a pop-up: "There can be only one winner. Please choose again." Then ask everyone again.
- "Chop pot" is always offered, for any set of eligible players. Each side pot is awarded separately, and only to players eligible for it.
- Show or muck, win percentages, the card fairness check and card replays are not available here, because the app never sees the cards. Leave them out quietly.
- **Undo:** up to 10 steps, within the current hand or the hand just finished. Each undo appears in the game log.

### 3.4 Ledger only
Enter players, buy-ins, rebuys and final stacks. If the final stacks do not equal the total buy-ins, show the exact difference and do not save until it is zero.

## 4. Rules engine

Write it as a pure TypeScript module with no network, storage, clock or randomness of its own. The same engine serves the server and every mode.

- 2–9 players. Defaults: 500-chip buy-in, 10/20 blinds, optional ante (off). The host can change the blinds from the next hand.
- Heads-up, the dealer button posts the small blind, acts first before the flop and last afterwards.
- A raise must be at least the size of the last full bet or raise. An all-in for less than a full raise does not reopen betting for players who have already acted.
- Return uncalled bets. Build side pots by contribution level; folded players' chips stay in but they cannot win.
- Odd chips from a split go one at a time to the winners nearest the left of the button.
- The button moves to the next active seat each hand, and the next two active seats post blinds.
- Someone joining mid-game is dealt in from the next hand after posting a big blind. Players sitting out post nothing in cash games.
- **Rebuys:** any time the player is not in a live hand, for 1 up to the table's buy-in amount each time, with no limit on the number. A player who has folded may rebuy at once; the chips count from the next hand. A request made during a live hand is queued until it ends. A player does **not** need to reach zero first. Tell new players this clearly, because the group used to play the other way.
- **Showdown:** the last aggressor shows first, or the first active player left of the button if nobody bet the river. Others may show or muck when they cannot win. All-in hands are turned face up once no more betting is possible.
- Burn cards are not used. Say so in the rules page.

### Agreed extras
Anyone can propose these between hands. The people affected must **all** agree.

| Extra | Rule | Who must agree |
|---|---|---|
| Straddle | Player left of the big blind posts 2× the big blind before the deal and acts last before the flop | Nobody; the player's choice, if the table setting is on |
| Bomb pot | Everyone antes (default 2 big blinds), there is no pre-flop betting, play starts at the flop | Everyone dealt in |
| 7-2 bounty | Winning with 7-2 and showing it collects a bounty (default 2 big blinds) from each player dealt in, up to what they have left | Everyone at the table; lasts until someone turns it off |
| Run it twice | With all betting closed, deal the remaining board twice; each board wins half of each pot, odd chip to the first | Everyone still in the hand |
| Rabbit hunt | After a hand ends early, reveal the cards that would have come | Nobody; any player in the hand may ask |

In real-cards mode, bomb pots, straddles and the 7-2 bounty work, with the winner claiming the bounty and the players confirming it.

### Tournament
Equal buy-ins, equal starting stacks, blinds rising on a schedule the host picks (default every 10 minutes), no rebuys by default. Default payouts: 2–4 players, winner takes all; 5–6 players, 70/30; 7–9 players, 50/30/20. Rounding remainders go to first place. The ledger records prize minus buy-in. Absent players still post blinds.

## 5. Playing together smoothly

**There is no turn timer.**

**Disconnecting**
- Seats, stacks and cards survive a refresh, lost signal, phone lock or browser restart. Reconnecting restores the exact state.
- If it is a disconnected player's turn, the others can start a vote after **20 seconds**, or **30 seconds** if only two players remain in the hand.
- If the vote passes, the player **checks when checking is free** and otherwise folds. They are then marked away: the same rule applies for the rest of the hand, and they sit out from the next one until they return.
- Reconnecting before the vote passes cancels it.
- If a player is connected but has not acted for 60 seconds, others can send a nudge (sound and buzz). After 2 minutes the same vote is available.

**Votes.** Unless stated otherwise, a vote needs more than half of the connected seated players, not counting the person it concerns. Ties fail. A vote lasts 30 seconds and its result goes in the log.

| Action | Needs |
|---|---|
| Fold or check an absent player | Majority |
| Kick a player | Majority; their stack is kept for the final count |
| Leave mid-game | Majority. If it passes, their final stack is recorded and they are done. If it fails, they may still go: they sit out and their stack is frozen until the end |
| Change blinds, pause, resume | Host; logged and announced |
| End the game | Host, between hands; everyone sees the final stacks first |

If the host is disconnected for 2 minutes, the next seated player becomes host. Log it.

**Spectators** see public information only. They see hidden cards and win percentages after the hand ends, or when all-in hands are face up.

## 6. Ledger and semesters

One shared ledger per semester for the whole club, visible to every signed-in user.

**Recording a game**
- When a game ends, its result is added to the ledger straight away and counts as approved. Each result adds up to exactly zero.
- Any player in that game can **object**, with a short reason, until the semester closes. The host is notified, and the game page shows "Objection raised" until it is resolved.
- **Fixing a result:** any player from that game can propose a correction. Everyone whose balance would change must approve. It expires after 7 days if they do not. An approved correction is a **new entry** linked to the original. Nothing is ever edited or deleted.
- Titles are automatic, such as "Mon 28 Dec, 9:40 pm, 6 players", with an optional place.

**Who owes whom**
- **Simplified** (default): match the biggest debtor with the biggest creditor repeatedly until all are zero. Break ties by user id so everyone sees the same answer.
- **Detailed**: do the same within each game, add the results up per pair and cancel opposite debts.
- Switching view affects only the person who switched it, never the group.
- Tapping a debt or balance shows the games behind it.
- Balances are always calculated from the entries, never stored as a separate truth.
- Include a "My games" filter and CSV export.

**Tamper evidence**
- Entries form a chain: `hash = SHA-256(previousHash + canonicalJSON(entry))`. One writer appends entries so the chain cannot split.
- Each result image carries the entry number and the first 12 characters of its hash. Once posted in the group's WhatsApp chat, it is an outside copy that the site owner cannot change.
- Browsers remember the last entry they saw and warn if history before it changes. "Check the ledger" recalculates the chain in the browser and shows the result in plain words.

**Admins**
- Suryansh is the first admin, plus one backup. Admin emails come from a secret and are never committed.
- Admins can start, name and close a semester, and appoint the backup admin.
- Closing **archives**: balances restart at zero and the old semester stays readable forever. It needs the semester's name typed as confirmation, and is blocked while a game is live or a correction is pending.
- Admins cannot edit balances, results or hands. Do not build any such tool.
- All admin actions are ledger entries that everyone can see.

## 7. Provably fair dealing (no-cards modes)

It must prove that nobody chose who got which cards, **without revealing folded hands**. Use exactly this scheme, with standard SHA-256 and HMAC-SHA-256.

1. **Seal two decks.** For decks A and B, the server makes a fresh 32-byte secret, shuffles 52 cards with it, and gives each position a random salt. Each leaf is `SHA-256(handId | deck | position | card | salt)`. It publishes both Merkle roots.
2. **Phones commit.** Each dealt-in player's browser creates 32 random bytes and sends only the hash. Browsers do this automatically.
3. **Phones reveal.** When all commitments are in, the server broadcasts the list. Only then do browsers reveal their values, and the server checks them.
4. **Combine.** `P = SHA-256(rootA | rootB | handId | revealed values in seat order)`. One bit of P chooses the deck to play. P also seeds a public shuffle of the 52 positions. Card number k dealt is the chosen deck's card at `position[k]`. Deal two rounds of hole cards by seat, then flop, turn, river, then any extra boards.
5. **Open the unused deck** completely, so every browser checks it holds 52 different cards. A faked deck would be caught about half the time, every hand.
6. **Prove each visible card.** Every card a player may see arrives with its salt and Merkle proof, and the browser checks it at once. Mucked cards are never opened.

Details:
- Use rejection sampling for every shuffle, never `% n` or sort-by-random.
- A disconnected player is skipped, but at least one phone must contribute. If a phone commits and then does not reveal within 5 seconds, scrap the hand before any card is shown, start again with new decks and without that phone, and log it.
- Show a small "Fair" mark on each hand. Tapping it opens a plain-language explanation, with the full data for the curious and a "check it yourself" button that runs in the browser.
- Keep the checker in its own small, readable file.

**Be honest about the limits.** The fairness page must say that the server has to know the cards to deal them, so whoever runs it could in theory look, and that no software can stop friends from showing each other their cards. Reduce the first risk: never write hidden cards to logs, provide no screen that shows them, and delete the secrets of unseen cards when the hand ends.

## 8. Helping beginners

- **First visit:** four or five illustrated cards: what PokerWise does; your chips and the semester ledger; you can rebuy any time you are not in a hand and need not wait for zero; everything is open, with a button to the GitHub repository; and "try a practice hand".
- **Practice hand:** a scripted, guided hand about 2 minutes long, with no other player and no ledger effect.
- **In the game:** one plain line on what is happening and what each button does ("Call: put in 40 to stay in"). Show "You have: pair of kings" when the app knows the cards. Hints can be turned off.
- **Always one tap away:** hand rankings with drawn cards, the rules, and a glossary. Poker words in help text open their meaning when tapped.
- **Empty and error screens** say what to do next.

**"How we keep it fair" page:** the sealed decks explained with pictures, the ledger chain, exactly what the host and admins can and cannot do, the limits from section 7, the link `https://github.com/The-Aethereal/PokerWise` (a config value; confirm it with Suryansh) and the commit the live site was built from.

## 9. After the game

- **Results screen:** final stacks, buy-ins, net result, biggest pot, number of hands, awards.
- **Awards** are calculated from the night's play and are playful, never mean. Examples: Biggest Bluffer, Calling Station, Rock of the Night, Comeback, Biggest Pot. Skip any that the mode's data cannot support.
- **Share:** create a good-looking PNG with date, players, results, awards and the ledger fingerprint, so someone who was not there can see what happened. "Share to WhatsApp" opens the phone's share sheet with the image attached, using the Web Share API with files. The person then picks the group; a website cannot post to a group by itself. Where file sharing is not supported, offer Download and Copy image.
- **Hand history and replayer:** step through each hand. Hidden cards appear only if they were shown, except the viewer's own.
- **Stats:** games, net result, biggest pot, VPIP, PFR, aggression. Results are public. Playing-style stats (VPIP, PFR, aggression) are **private unless the player chooses to share them**.
- **Leaderboard:** per semester and all time.

## 10. Fun

- Text chat and quick emoji reactions.
- Throwing a tomato, a paper ball, a flower and similar at a player, with a short animation. Limit the rate; each player can turn it off for themselves.
- Avatars from a built-in illustrated set, with several card backs. No image uploads.
- Card and chip sounds, plus a "your turn" sound. Use vibration where supported (iPhones do not allow it in the browser). Sounds have a switch in settings.
- **Voice chat** in online mode only: peer-to-peer WebRTC, joined by choice, muted at first, using a free STUN server. Some networks block direct connections, so support an optional TURN server through config, and show a clear message when a connection fails. The game must work fully without voice.

## 11. Look and feel

Five themes, chosen per user, with **Royal velvet as the default**:

| Theme | Background | Table | Accent | Text | Text on accent |
|---|---|---|---|---|---|
| Midnight emerald | `#0E1512` | `#14573F` | `#D9B45B` | `#F1EEE3` | `#1A1405` |
| **Royal velvet** | `#1A0E12` | `#6B1D2E` | `#E3B778` | `#F7E9E4` | `#2A1408` |
| Deep ocean | `#0B1524` | `#154A73` | `#4FD1C5` | `#E8F1F8` | `#06231F` |
| Slate and ember | `#16181D` | `#2F3640` | `#FF8A5B` | `#F0F1F3` | `#2B1206` |
| Neon night | `#0F0B1E` | `#2E1F5E` | `#FF4FA3` | `#F1ECFF` | `#2A0518` |

- Define every colour as a token. Themes change tokens only. Derive the remaining shades yourself.
- It should feel like a well-made card table: rich colour, crisp cards, satisfying chips, calm screens. Avoid a generic dashboard look.
- Design for a 360 px wide phone first, then a laptop. The table screen must be readable from 3 metres away.
- On phones, action buttons sit within thumb reach and are at least 44 px tall. The raise control has a slider, +/− buttons, typed entry and quick sizes (min, half pot, pot, all-in). All-in asks for confirmation.
- Text contrast meets WCAG AA in every theme. Suits differ by shape as well as colour. Support keyboard use, screen readers and reduced motion.
- Animation supports understanding: chips move to the pot, cards slide from the dealer, the winner's pot travels to them.
- Keep the screen awake during a game where the browser allows it. Make the site installable from the browser.

**Languages:** English is the default. Also Hindi, Gujarati, Marathi, Bengali, Punjabi, Haryanvi, French, Spanish, Swahili and Japanese, chosen in settings.
- All text comes from language files from the first phase onward. Adding a language means adding one file.
- Keep the familiar table words (call, raise, fold, check, all-in) recognisable in every language and explain them locally.
- Load each script's font only when needed. Check long words and Indic scripts for clipping, including in the shared image.
- Mark machine-made translations as needing a native reader's check. Haryanvi needs this most.

## 12. Technical direction

- TypeScript in strict mode throughout. React with Vite for the interface.
- Cloudflare **Workers Free plan**: static assets for the site, one **Durable Object** per live table, one Durable Object as the only ledger writer, and **D1** for lasting data.
- The free address is on `workers.dev`.

**Free limits to design for** (checked 28 Dec 2026; confirm in the current docs before relying on them)
- Workers: 100,000 requests a day and 10 ms of CPU per request. Static files are free and unlimited.
- Durable Objects: 100,000 requests and 13,000 GB-seconds a day, SQLite storage only. Incoming WebSocket messages count at 20 to 1; outgoing messages are free.
- 100,000 rows written a day for Durable Objects, and the same daily figure for D1. D1 queries fail once the limit is passed.

**What follows from that**
- Use the WebSocket **Hibernation** API. Memory can vanish between messages, so save table state to the object's storage before acknowledging an action.
- Use alarms for delays (vote windows, blind levels), not long `setTimeout` calls.
- Write a finished hand to D1 as one compact record, not one row per action.
- Calculate win percentages in the browser, only from cards that are already public.
- Do the shuffling and hashing in the Durable Object, not the entry Worker.

**Correctness and security**
- Every action carries a unique id and the state version it was based on, so double taps and resends do nothing extra.
- Build each player's view with a single function that starts from nothing and adds what that player may see. Never send full state and hide it in the interface.
- Validate every message with a schema. Limit rates for actions, chat and throws. Escape all user text.
- Sessions use secure, HttpOnly cookies. Check the origin on WebSocket connections.
- The repository is public. Keep secrets, admin emails and real players' data out of it, including in tests and screenshots.

## 13. Phases

Finish a phase, meet its "done when" list, update `PROGRESS.md`, commit, then stop and report. Suryansh starts the next phase.

**Phase 1: Foundation.** Project setup, design tokens and five themes, language files (English), Google sign-in, profile, app shell, first deployment.
*Done when:* an IITR account can sign in on the live site, a Gmail account is refused, and all five themes work at 360 px and 1440 px.

**Phase 2: Engine and real-cards mode on one phone.** The betting engine, side pots, undo, mode questions, member picker, winner and chop screens.
*Done when:* the engine tests in section 14 pass, and a 6-player game with rebuys, a three-way all-in and a chopped side pot can be played on one phone.

**Phase 3: Ledger.** Semesters, results, objections, corrections, who-owes-whom, hash chain, admin screens, ledger-only mode, basic shared image.
*Done when:* two semesters can be run from start to archive, every total is zero, and a deliberately altered past entry is detected in the browser. **This is the first version the group can really use.**

**Phase 4: Live tables.** Durable Object tables, join by link, code and QR, real cards on everyone's own phone, reconnecting, votes, host change, spectators, chat.
*Done when:* six browsers complete a game while some refresh, disconnect and return mid-hand, with no lost or repeated action.

**Phase 5: Full card game.** Hand evaluator, fair dealing, online mode, table screen, show or muck, all-in reveal, win percentages.
*Done when:* the evaluator, fairness and secrecy tests in section 14 pass, and full games can be finished in both online and table-screen modes.

**Phase 6: Learning and history.** Welcome cards, practice hand, hints, rules, glossary, fairness page, hand replayer, stats, leaderboard, awards, final shared image.
*Done when:* a fresh reviewer who acts as a complete beginner can get from sign-in to a finished hand using only what is on screen.

**Phase 7: Extras.** Tournament, straddle, bomb pot, 7-2 bounty, run it twice, rabbit hunt, throws, avatars, card backs, sounds.
*Done when:* each extra has engine tests, and chips still balance in random games with the extras mixed in.

**Phase 8: Languages, voice and polish.** All translations, voice chat, accessibility, performance, a full visual pass, README with screenshots made from invented players.
*Done when:* every main screen has been looked at in every theme on phone and laptop, no language clips or overlaps, and the remaining weak points are listed honestly.

## 14. Tests that matter

- **Chips never appear or vanish.** Run at least 10,000 random hands with 2–9 players, uneven stacks, rebuys and side pots. After every action, stacks plus pots equals total buy-ins.
- **Side pots** match a separate, simple brute-force calculation on random cases.
- **Evaluator:** all 2,598,960 five-card hands give the known counts: royal flush 4, other straight flush 36, four of a kind 624, full house 3,744, flush 5,108, straight 10,200, three of a kind 54,912, two pair 123,552, one pair 1,098,240, high card 1,302,540. Also test ties, kickers, the wheel (A-2-3-4-5) and playing the board on seven cards.
- **Named betting cases:** heads-up blinds, big blind's option, short all-in not reopening betting, uncalled bet returned, odd chips, everyone all-in before the flop.
- **Secrecy:** record every message sent to every device over many hands. No device ever receives a card it should not see, including the table screen, spectators, reconnects, error messages and history.
- **Fairness:** the browser checker accepts honest hands and rejects a swapped card, a changed salt, a late commitment and a deck with a duplicate. Card positions look uniform over many deals.
- **Ledger:** every entry adds to zero, both debt views give each person the same net balance, and any change to past data breaks the chain check.
- **Whole-app checks** in a real browser with six players, at phone and laptop sizes, for each mode.

## 15. Needed from Suryansh

Ask for these when the phase needs them, with exact click-by-click steps:
1. Phase 1: an empty public GitHub repository, a free Cloudflare account, and a Google OAuth client (External audience, published, basic profile and email access only).
2. Phase 1: the admin email, entered by him as a secret.
3. Phase 3: the backup admin's email and the first semester's name.
4. Phase 8, optional: TURN server details for voice chat.
