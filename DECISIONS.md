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
