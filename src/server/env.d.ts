interface PokerWiseEnv {
  DB: D1Database;
  LEDGER: DurableObjectNamespace<import("./ledger").Ledger>;
  TABLES: DurableObjectNamespace<import("./table").Table>;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Optional relay for voice chat, for networks that block direct connections. */
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  /** Player ID of the first admin, as shown on their You page. Never an email address: those are easy to guess. */
  ADMIN_ID?: string;
}

/** True only in builds made for local tests. See wrangler.jsonc. */
declare const __TEST_LOGIN__: boolean;
declare const __COMMIT__: string;
