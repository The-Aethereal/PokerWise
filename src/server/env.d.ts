interface PokerWiseEnv {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_EMAILS?: string;
}

/** True only in builds made for local tests. See wrangler.jsonc. */
declare const __TEST_LOGIN__: boolean;
declare const __COMMIT__: string;
