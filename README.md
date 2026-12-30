# PokerWise

**Poker night with friends, where everyone can check the deal and nobody can quietly change the score.**

PokerWise is a free website for a group of IIT Roorkee students who play No-Limit Texas Hold'em with chips that are only ever points. It runs the whole game, or just the part they lack equipment for, and keeps one chip ledger for the semester.

**[Open PokerWise](https://pokerwise.suryanshsaxena05.workers.dev)** (playing needs an IITR Google account) · **[See how the deal stays fair](https://pokerwise.suryanshsaxena05.workers.dev/fair)** (open to everyone)

<a href="https://cdn.jsdelivr.net/gh/The-Aethereal/PokerWise@0665982/docs/demo.mp4"><img src="docs/demo.jpg" alt="Watch the one-minute PokerWise demo, with sound and captions" width="100%"></a>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/deal-dark.svg">
  <img src="docs/deal-light.svg" alt="A hand dealt fairly: two decks are sealed, three phones each add a secret number, the numbers pick deck B, deck A is opened to show 52 different cards, and ada's full house beats mia's flush." width="100%">
</picture>

<sub>A real hand, dealt by the table's own code and proved by the browser's own check. <code>npm run draw</code> deals another.</sub>

| A table on your phone | A practice hand for beginners | The semester's ledger |
|---|---|---|
| ![An online table on a phone, with two hole cards and three shared cards](docs/table.png) | ![The practice hand, which explains each move](docs/practice.png) | ![Balances for the semester](docs/ledger.png) |

![A laptop used as the table while phones hold the cards](docs/table-screen.png)

<sub>A laptop or TV can be the table, while each phone holds its owner's cards. All players in these pictures are invented.</sub>

## What it does

- **Five ways to play:** online, a laptop or TV as the table with cards on phones, real cards with one phone or with everyone's own, or just the ledger
- **The full game:** side pots, rebuys, tournaments, straddles, bomb pots, a seven-two bounty and running it twice
- **For beginners:** a guided practice hand, hints, rules and a glossary
- **For the group chat:** a picture of every result, awards for the night, replays and statistics
- **Eleven languages, five themes,** voice chat between browsers, and tomatoes to throw

## Why the deal is fair

1. Before each hand the server shuffles two decks and publishes a fingerprint of each, the root of a Merkle tree over 52 salted cards. From then on it cannot swap a card.
2. Every phone promises a secret random number, then reveals it. The SHA-256 of all of them picks the deck and the places to deal from, so neither the server nor any player can steer the cards.
3. The unused deck is opened completely. A server that slips in a fake deck is caught about half the time, on every single hand.
4. Each card arrives with proof of the place it was sealed in, and every browser checks it. The dealer ([dealer.ts](src/server/dealer.ts)) and the checker ([check.ts](src/cards/check.ts)) are written separately, so a mistake in one shows up as a failed check.

What this cannot do: the server has to know the cards to deal them, so whoever runs it could in theory look. The site says so too.

The ledger works in the same spirit. Entries are only ever added, each carries a hash of the one before, and every browser recalculates all of them. A correction is a new entry that everyone affected has agreed to. Nobody has a button that changes a balance, admins included.

## How it is built

```mermaid
flowchart LR
  P["Phones and laptops<br/>React, checks every card"] <-->|WebSocket| T["Table<br/>one Durable Object per game"]
  P <-.->|"voice, browser to browser"| P
  P -->|HTTPS| W["Cloudflare Worker<br/>Hono"]
  W --> T
  W --> L["Ledger<br/>one Durable Object, the only writer"]
  T -->|result| L
  L --> D[("D1<br/>hash-chained entries")]
```

It is TypeScript throughout and fits Cloudflare's free plan. The rules are a [pure engine](src/engine) without any network or clock, shared by all ways to play.

The tests play 10,000 random hands and check after every action that no chip appears or vanishes, count every kind of hand among all 2,598,960 five-card hands, and record everything sent to every device to prove that nobody receives a card they should not see. Six real browsers then play whole games, with some refreshing and losing their connection on the way.

[PROGRESS.md](PROGRESS.md) says what works and what is still weak, [BRIEF.md](BRIEF.md) is the full plan and [DECISIONS.md](DECISIONS.md) records the choices made along the way.

## Run it locally

Needs Node 24.

```bash
npm install
npm run dev
```

Open `http://localhost:8787/auth/test-login?player=1` to sign in as an invented player (1 to 99). That address exists only in local test builds.

## Test it

```bash
npm run typecheck
npm test
npx playwright install chromium-headless-shell
npm run test:browser
```

The browser tests save pictures of every screen in every theme to `screenshots/`.

## First deployment

Everything here fits Cloudflare's free plan.

1. **Cloudflare.** Create a free account at <https://dash.cloudflare.com/sign-up>. Open **Workers & Pages** once and choose your `workers.dev` name if asked. Then run `npx wrangler login` and approve it in the browser.
2. **Database.** Run `npx wrangler d1 create pokerwise`. Copy the `database_id` it prints into the `d1_databases` entry in `wrangler.jsonc`, and commit. The id is not a secret.
3. **Site.** Run `npm run deploy`. It prints the live address, `https://pokerwise.<your-name>.workers.dev`.
4. **Google.** At <https://console.cloud.google.com>:
   1. Create a project called PokerWise.
   2. Open **Google Auth Platform** and choose **Get started**. App name: PokerWise. Audience: **External**.
   3. Under **Data Access**, add only `openid`, `userinfo.email` and `userinfo.profile`.
   4. Under **Clients**, create a client of type **Web application**. Add one **Authorized redirect URI**: the live address followed by `/auth/google/callback`.
5. **Secrets.** Run each of these and paste the value when asked:

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

   Once you can sign in (step 6), do that on the live site, open **You**, copy **Your player ID**, and make yourself the first admin with it:

   ```bash
   npx wrangler secret put ADMIN_ID
   ```

   After that, open **Ledger**, **Admin page** to start the first semester and choose the backup admin.
6. **Try it in Testing.** Under **Audience**, add an IITR account and a Gmail account as **Test users**. While the status is Testing, Google turns everyone else away. Check that the IITR account gets in and that PokerWise itself refuses the Gmail one.
7. **Publish.** Google keeps **Publish app** switched off until **Branding** is complete. There, fill in the app name, the support email, the home page (the live address) and the privacy policy (the live address followed by `/privacy`). If asked for an authorised domain, give `<your-name>.workers.dev`. Do not upload a logo, because that starts a review by Google. Then choose **Audience**, **Publish app**.

After that, `npm run deploy` is all an update needs.

### Optional: a relay for voice chat

Voice goes straight from phone to phone. Some networks, often campus Wi-Fi, block that. A TURN relay gets around it. With the details from any TURN provider, run:

```bash
npx wrangler secret put TURN_URL
npx wrangler secret put TURN_USERNAME
npx wrangler secret put TURN_CREDENTIAL
```

Signed-in players' browsers receive these details, so use ones made for this purpose only. Without them, voice works wherever direct calls do.

## Add a language

Copy `src/client/languages/en.json` to a file named after the language code, such as `hi.json`, and translate the values. Keep the `{blanks}` and the first half of every `[[term|shown words]]` as they are. Nothing else has to change, and `npm test` points out anything missing.

All languages except English were translated by machine. Corrections from native speakers are very welcome, for Haryanvi most of all.

## Licence

[MIT](LICENSE)
