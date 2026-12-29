# PokerWise

A free website for a group of IIT Roorkee students who play No-Limit Texas Hold'em together. It runs the game, or whichever part they lack equipment for, and keeps a shared chip ledger for the semester.

| | | |
|---|---|---|
| ![An online table on a phone, with two hole cards and three shared cards](docs/table.png) | ![The practice hand, which explains each move](docs/practice.png) | ![Balances for the semester](docs/ledger.png) |

![A laptop used as the table while phones hold the cards](docs/table-screen.png)

The players in these pictures are invented.

## What it does

- **Five ways to play:** online, a laptop or TV as the table with cards on phones, real cards with one phone or with everyone's own phone, or just the ledger.
- **Fair dealing you can check:** every phone helps to shuffle, and every browser checks each card it is shown.
- **A ledger nobody can quietly change:** entries are chained together, only ever added, and checked in every browser. Corrections need a yes from everyone affected.
- **For beginners:** a guided practice hand, hints, rules and a glossary.
- **Eleven languages, five themes,** and voice chat for online tables.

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
