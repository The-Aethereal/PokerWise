# Decisions

Choices made where the brief was silent, newest phase last.

## Phase 1

- **One Worker, no framework on top.** Vite builds the site and Wrangler builds the Worker. Cloudflare's own Vite plugin was tried and dropped: version 2 no longer reads Wrangler configuration.
- **Hono, Zod, jose, wouter.** Small libraries for routing, message checks, token verification and page addresses.
- **Google sign-in uses the server-side code flow** (state, nonce and PKCE), not Google's button script. It works without pop-ups and loads nothing from Google on our pages. The ID token is still fully verified, as the brief asks.
- **`name@iitr.ac.in` is refused.** The brief says the domain ends in `.iitr.ac.in`, so a department part is required. The `hd` claim may be `iitr.ac.in` itself.
- **Sign-in logs the result and the `hd` value only**, never the name or email. That is how the first real IITR login can be checked.
- **Sessions last 60 days** and live in D1 as SHA-256 hashes, so signing out really ends them.
- **The email address is stored but shown only to its owner.** It is needed to recognise admins.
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
- **Only people in a game can open it** for now. Spectators come in phase 4.
- **Any signed-in player can be picked for a game**, unless they are seated at another.
- **Files are rechecked on every visit** instead of being kept for a year. While a deploy spreads, a missing file is answered with the home page, and a browser that kept that answer would stay broken.
