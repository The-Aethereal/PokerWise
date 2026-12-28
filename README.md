# PokerWise

A free website for a group of IIT Roorkee students who play No-Limit Texas Hold'em together. It runs the game, or whichever part they lack equipment for, and keeps a shared chip ledger for the semester.

It is being built in phases. [PROGRESS.md](PROGRESS.md) says what works today, [BRIEF.md](BRIEF.md) is the full plan and [DECISIONS.md](DECISIONS.md) records the choices made along the way.

## Run it locally

Needs Node 24.

```bash
npm install
npm run dev
```

Open `http://localhost:8787/auth/test-login?player=1` to sign in as an invented player (1 to 6). That address exists only in local test builds.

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
   2. Open **Google Auth Platform** and choose **Get started**. App name: PokerWise. Audience: **External**. Do not upload a logo, because that starts a review by Google.
   3. Under **Data Access**, add only `openid`, `userinfo.email` and `userinfo.profile`.
   4. Under **Audience**, choose **Publish app**.
   5. Under **Clients**, create a client of type **Web application**. Add one **Authorized redirect URI**: the live address followed by `/auth/google/callback`.
5. **Secrets.** Run each of these and paste the value when asked:

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ADMIN_EMAILS
   ```

   `ADMIN_EMAILS` is a comma-separated list. They must be IITR addresses, because nobody else can sign in.

After that, `npm run deploy` is all an update needs.

## Add a language

Copy `src/client/languages/en.json` to a file named after the language code, such as `hi.json`, and translate the values. Nothing else has to change.

## Licence

[MIT](LICENSE)
