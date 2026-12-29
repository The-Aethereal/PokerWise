# Decisions

Choices made where the brief was silent, newest phase last.

## Phase 1

- **One Worker, no framework on top.** Vite builds the site and Wrangler builds the Worker. Cloudflare's own Vite plugin was tried and dropped: version 2 no longer reads Wrangler configuration.
- **Hono, Zod, jose, wouter.** Small libraries for routing, message checks, token verification and page addresses.
- **Google sign-in uses the server-side code flow** (state, nonce and PKCE), not Google's button script. It works without pop-ups and loads nothing from Google on our pages. The ID token is still fully verified, as the brief asks.
- **`name@iitr.ac.in` is refused.** The brief says the domain ends in `.iitr.ac.in`, so a department part is required. The `hd` claim may be `iitr.ac.in` itself.
- **Sign-in logs the result and the `hd` value only**, never the name or email. That is how the first real IITR login can be checked.
- **Sessions last 60 days** and live in D1 as SHA-256 hashes, so signing out really ends them.
- **The email address is stored but shown only to its owner**, so they can see which account they used. Nothing is decided by it.
- **Nicknames** are up to 20 characters. Invisible and direction-changing characters are refused, because they can imitate another player. Two players may share a nickname, since the real name is always shown.
- **The fake-player login is off in `wrangler.jsonc`** and turned on only by the local test commands. A test builds the production Worker and checks the code is absent. `minify` must stay on, because that step removes it.
- **Themes set the five colours from the brief**; every other shade is mixed from them in `tokens.css`. A browser test measures contrast in all five.
- **Fonts:** Young Serif for headings and card ranks, Instrument Sans for the rest. Both are served from our own site.
- **The brand name and Google's logo colours** are the only interface items outside the language and token files.
- **Licence:** MIT.
- **The privacy page must match the code.** Update it whenever what is stored, shown or logged changes, starting with games and the ledger. Cloudflare's per-request logs are off, so its statement about logs stays true.

## Phase 2

- **The one-phone game already runs on the server**, in one Durable Object per game, rather than only in the phone. The brief says the server decides everything, a dead battery then loses nothing, and phase 4 builds on the same object.
- **The engine never knows the cards.** Whoever knows the winners sends them: a person now, the hand evaluator in phase 5.
- **Several short all-ins can reopen betting together** once they add up to a full raise, as in tournament rules. One short all-in never does.
- **An opening all-in below the big blind** does not lower the minimum: the next raise is that bet plus a big blind.
- **Antes are posted before blinds** and do not count towards the bet to call.
- **Anyone who misses a hand posts a big blind to come back**, the same as someone joining late. Otherwise sitting out would be a way to skip the blinds.
- **Pots are awarded main pot first.** The winner is already selected for later pots they can win, because the best hand there is the same. A pot only one player can win goes to them without a question.
- **Undo** covers the current hand and the one just finished; once a hand ends, only that hand. Someone who joined stays at the table whatever is undone. Ending a game cannot be undone, so it shows the final stacks first.
- **One waiting rebuy per player during a hand**, so the limit per rebuy holds.
- **Any seated player can take the game over on their own phone**, and it is logged. Without this a dead phone would lock everyone in an unfinished game until phase 4 brings host changes.
- **Any signed-in student with a table's link or code can watch it** (since phase 4). There is no list of running games.
- **Any signed-in player can be picked for a game**, unless they are seated at another.
- **Files are rechecked on every visit** instead of being kept for a year. While a deploy spreads, a missing file is answered with the home page, and a browser that kept that answer would stay broken.

## Phase 3

- **Admins are recognised by player ID, not by email** (Suryansh's decision, replacing the brief). College addresses follow a pattern and are easy to guess. Knowing one never let anyone sign in, but nothing should rest on it. The first admin's ID is a secret; the backup is chosen in the app and recorded as a public entry.
- **Only the first admin chooses the backup**, so the role cannot be passed on or used to push the first admin out.
- **Entries keep the name a player had at the time.** Otherwise renaming two accounts in the database would swap their balances without breaking the chain. The cost is that names in the ledger cannot be removed, and the privacy page says so.
- **The database refuses edits and deletes** of ledger entries through triggers. Someone who controls the database could remove those, which is what the chain, the browser's memory and the shared images are for.
- **Every game needs an open semester.** A game cannot start without one, and a semester cannot close while a game runs. Both are checked in the same database step as the write.
- **A typed-in result must be entered by one of its players.** It counts at once like any other, and the others can object or correct it.
- **A correction needs everyone whose figures change**, not only whose balance changes, and shows old and new figures. It resolves only the objections of people who agreed to it.
- **One correction per game can wait at a time.** A single "I don't agree" ends it, and someone who proposes a change to their own figures has agreed to it.
- **Players can be added by a correction, never removed.** Someone recorded by mistake is set to zero.
- **The browser loads the whole ledger and checks all of it** on each Play or Ledger page. A semester is a few hundred small entries.
- **Semester names cannot be reused or changed.**
- **An altered ledger shows a warning and no figures.** One that was rebuilt consistently is still shown, under its warning, because the browser cannot tell which version is right.
- **A finished table stays unfinished until its ledger entry exists**, and is tried again whenever someone from it opens PokerWise.
- **Each player can add 30 entries and proposals a day.** Entries are permanent, so nobody may flood the ledger. Finished tables do not count.

## Phase 4

- **Moves travel as ordinary requests and everything else is pushed over a live connection.** Each move carries an id and the moment of the hand it was meant for, so a lost answer can be sent again safely. A rebuy or a chat message does not make someone else's tap out of date.
- **A phone says hello every 8 seconds.** After 20 seconds of silence it counts as disconnected, because a lost signal often cannot say goodbye. Cloudflare answers these without waking the table.
- **"Away" is separate from sitting out.** An away player checks when that is free and otherwise folds. They come back with a button rather than automatically, because returning costs a big blind.
- **A missing player does not hold up the showdown.** The same vote skips their answer. If nobody left in the hand can answer, the host does.
- **An all-in player who goes away can still win.**
- **Voters are fixed when a vote starts.** One vote runs at a time, and starting one counts as a yes.
- **Leaving before the first hand needs no vote** and gives the seat back.
- **The next dealer or the host can start a hand.**
- **The automatic host change applies only with own phones.** With one phone, a locked screen would otherwise hand the game to whoever happened to be watching.
- **Join codes** have six characters without 0, O, 1 and I, and stop working when the game ends.
- **Chat is kept to the last 50 messages** and deleted when the game ends. Watchers can read it but not write.
- **A game without a single hand is not recorded** in the ledger.
- **QR codes are drawn by `uqr`**, a small library without dependencies.

## Phase 5

- **The dealer and the checker are written separately** (`src/server/dealer.ts` and `src/cards/check.ts`), so a mistake in one shows up as a failed check. The checker uses only the browser's own SHA-256.
- **Exact formats:** a sealed card is `SHA-256(hand|deck|position|card|salt)` with cards like `Th`; two neighbours combine as `SHA-256(left|right)`, and an odd one out moves up unchanged. Salts are 16 random bytes. The first bit of P picks the deck.
- **Cards are dealt from the left of the button**, one round and then another.
- **A phone that never sends its promise within 5 seconds is left out.** One that promises and then does not reveal causes a new deal without it. If people sit down or leave meanwhile, the deal also starts again.
- **The table keeps only the cards this hand can use**, and deletes those too when the hand ends. To show cards afterwards, a player's phone sends them back with their proofs, and the table checks them.
- **Undo does not exist when the app deals**, because cards that were seen cannot be unseen.
- **At a showdown the last aggressor and every winner show automatically.** Others can choose to show until the next hand.
- **When nobody can bet any more, hands turn face up** and the board follows, one street every 2.5 seconds.
- **Any seated player can start the next hand** when the app deals.
- **Win chances** are exact with one or two cards to come and otherwise estimated from 6,000 random boards, always on the viewer's own device.
- **A table screen needs no sign-in.** It shows a random code, and a player at the table links it by scanning. That code opens only what everyone at the table sees, and is forgotten after two days.
- **Finished hands** go to D1 as one record each, with only the cards everyone saw. The latest two stay with the table until undo can no longer reach them.
- **After an independent review, the check also compares every card's place, the full list of promises and the dealing order** with what the phone saw before it gave its number away. A phone that took no part shows "Checked" instead of "Fair", and a failed hand stays visible until dismissed.
- **Pausing cancels a shuffle in progress**, and an all-in board waits until play resumes.

## Phase 6

- **The practice hand runs on the real rules engine and the real table screen**, with a fixed script, so it cannot teach something the game does differently.
- **Own hidden cards are kept only on the player's device** for replays, for the last 30 games. The server has already deleted them.
- **Only people who played a game can replay its hands** or read its log afterwards, because hands reveal playing styles, which are private.
- **Awards need someone to stand out:** ties give none, and most need a minimum number of hands or moves. They are calculated from counts kept while the game runs.
- **Playing style** counts hands with the usual definitions: joining (VPIP), raising before the flop (PFR), and bets and raises per call. The interface uses plain words for them.
- **The welcome cards show once per browser**, and the hint switch belongs to the device.
- **Poker words in help text are marked `[[term|shown words]]`** in the language files, and a test checks that each one has a glossary entry.

## Phase 7

- **Agreements are asked at the table:** everyone affected gets a yes or no, one no is enough, and silence counts as no after 30 seconds. With one phone, the operator records what the group agreed out loud.
- **Straddles need 2 big blinds in the stack** and three players. The next raise is then at least another 2 big blinds.
- **A bomb pot takes no blinds.** The button still moves.
- **The 7-2 bounty** counts any seven and two, also after a chop. When the app deals, it is collected as soon as the winner's cards are on show. With real cards on own phones, most of the others confirm it by vote, so that no single player can refuse.
- **Run it twice** is offered for 10 seconds when the host switched it on and everyone in the hand is connected. The second board uses the next cards of the same sealed deck, and is checked like the first.
- **Rabbit hunting** needs the cards that would have come, so after an early end only those are kept, for up to two minutes or until the next hand. All other hidden cards are deleted at once, as before.
- **Tournaments:** the starting stack equals the buy-in. Blinds rise between hands by time played, without counting pauses. Players who go out in the same hand rank by the chips they started it with, and equal ones share the prizes. If the host ends early, everyone still in ranks by chips. Absent players keep getting cards and paying blinds. Buying back in is off unless the host allows it, and always costs the full buy-in.
- **Nobody can join a tournament after its first hand.**
- **Sounds are generated in the browser**, so there is nothing to download. Sounds and flying objects are switched per device, pictures and card backs per account.
- **Hints also guard against folding when checking is free.** Turning hints off removes that question.
- **"You" labels a player's own seat** on their own screen. Everyone else sees the real name.

## Phase 8

- **Voice goes directly between browsers** (WebRTC, everyone to everyone), so it costs nothing and nobody can record it on the way. The table only introduces the browsers to each other. It is offered at online tables and is off when everyone sits in one room.
- **Public STUN servers from Cloudflare and Google** help browsers find each other. A TURN relay is optional and set with secrets.
- **Translations were made by machine**, and the language menu says so. The table words (call, raise, fold, check, all-in) stay recognisable in every language, because that is what people say aloud.
- **Haryanvi was adapted from the Hindi by rules**, as it has no fixed spelling. Browsers do not know it either, so its dates and numbers follow Hindi.
- **Every language shows the digits 0 to 9**, as printed on cards and chips and used for typing amounts.
- **Letters our fonts lack** come from the Noto Sans fonts, fetched from our own site only when a language needs them.
- **Languages and less-used pages load on demand.** The first download stays under 150 KB compressed, and a test guards that. The table itself is fetched in advance, so opening one does not wait.
- **`@cloudflare/vitest-plugin`** replaced its older name, which cleared all warnings from `npm audit`.
