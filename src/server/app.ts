import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { AVATARS, CARD_BACKS, THEMES } from "../shared/config";
import { cleanNickname } from "../shared/nickname";
import type { Me, MeResponse, SignInProblem } from "../shared/api";
import { CommandBody, NewGameBody } from "../shared/games";
import { LedgerAction } from "../shared/ledger-api";
import { savePreferences, SESSION_SECONDS, signIn, signOut, userForToken, type Identity } from "./accounts";
import { randomToken, sha256 } from "./bytes";
import { checkEligibility } from "./eligibility";
import { CODE, connect, connectScreen, currentGame, findByCode, linkScreen, listMembers, readGame, readLog, readScreen, SCREEN_TOKEN, sendCommand, startGame, takeOver } from "./games";
import { readLedger, theLedger } from "./ledger";
import { readHands, readStats, readSummary } from "./history";
import { authorizeUrl, exchangeCode, googleKeys, verifyIdToken, type Fetch, type GoogleClient } from "./google";
import { testPlayer } from "./test-login";

type App = { Bindings: PokerWiseEnv };
type Ctx = Context<App>;

const SESSION = "__Host-session";
const PENDING = "__Host-signin";
const PENDING_SECONDS = 10 * 60;
const COOKIE = { path: "/", secure: true, httpOnly: true, sameSite: "Lax" } as const;

const PreferencesBody = z.strictObject({
  nickname: z.string().max(500).nullable().optional(),
  theme: z.enum(THEMES).optional(),
  shareStyle: z.boolean().optional(),
  avatar: z.int().min(0).max(AVATARS - 1).optional(),
  cardBack: z.int().min(0).max(CARD_BACKS - 1).optional(),
  language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/).optional(),
});

export function createApp(fetcher: Fetch = (url, init) => fetch(url, init)): Hono<App> {
  const app = new Hono<App>();
  let keys: JWTVerifyGetKey | undefined; // Google's public keys, kept while this Worker instance lives.

  app.use(async (c, next) => {
    // Cookies are SameSite=Lax already; this also refuses any changing request sent from another site.
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.header("origin") !== new URL(c.req.url).origin) {
      return c.json({ error: "wrong_origin" }, 403);
    }
    await next();
    if (c.res.status === 101) return; // a live connection has no headers to add
    c.header("cache-control", "no-store");
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "no-referrer");
  });

  app.onError((error, c) => {
    console.error(JSON.stringify({ event: "server_error", path: new URL(c.req.url).pathname, message: error.message }));
    return c.json({ error: "server_error" }, 500);
  });

  app.get("/auth/google", async (c) => {
    const client = googleClient(c);
    if (!client) return backWith(c, "not_configured");
    const [state, nonce, verifier] = [randomToken(), randomToken(), randomToken()];
    setCookie(c, PENDING, [state, nonce, verifier].join("."), { ...COOKIE, maxAge: PENDING_SECONDS });
    return c.redirect(authorizeUrl(client, { state, nonce, challenge: await sha256(verifier) }));
  });

  app.get("/auth/google/callback", async (c) => {
    const client = googleClient(c);
    if (!client) return backWith(c, "not_configured");
    const [state, nonce, verifier] = (getCookie(c, PENDING) ?? "").split(".");
    deleteCookie(c, PENDING, COOKIE);
    if (!state || !nonce || !verifier || c.req.query("state") !== state) return backWith(c, "expired");
    if (c.req.query("error")) return backWith(c, "cancelled");
    const code = c.req.query("code");
    if (!code) return backWith(c, "failed");

    let claims;
    try {
      keys ??= googleKeys(fetcher);
      claims = await verifyIdToken(await exchangeCode(fetcher, client, code, verifier), keys, client.id, nonce);
    } catch (error) {
      console.warn(JSON.stringify({ event: "signin_failed", message: (error as Error).message }));
      return backWith(c, "failed");
    }

    const eligible = checkEligibility(claims);
    // `hd` names an organisation, not a person. It is logged so the first real IITR login can be checked.
    console.log(JSON.stringify({ event: "signin", result: eligible.ok ? "ok" : eligible.reason, hd: claims.hd ?? null }));
    if (!eligible.ok) return backWith(c, eligible.reason);

    const email = claims.email as string;
    const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : email.split("@")[0]!;
    await startSession(c, { sub: claims.sub!, email, name });
    return c.redirect("/");
  });

  app.post("/auth/signout", async (c) => {
    const token = getCookie(c, SESSION);
    if (token) await signOut(c.env.DB, token);
    deleteCookie(c, SESSION, COOKIE);
    return c.body(null, 204);
  });

  if (__TEST_LOGIN__) {
    app.get("/auth/test-login", async (c) => {
      const who = testPlayer(Number(c.req.query("player") ?? 1));
      if (!who) return c.json({ error: "no_such_player" }, 404);
      await startSession(c, who);
      return c.redirect("/");
    });
  }

  app.get("/api/me", async (c) => c.json<MeResponse>({ user: await currentUser(c) }));

  app.patch("/api/me", async (c) => {
    const user = await currentUser(c);
    if (!user) return c.json({ error: "signed_out" }, 401);
    const body = PreferencesBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const { nickname, ...rest } = body.data;
    if (nickname === undefined) {
      await savePreferences(c.env.DB, user.id, rest);
    } else {
      const cleaned = cleanNickname(nickname ?? "");
      if (!cleaned.ok) return c.json({ error: `nickname_${cleaned.problem}` }, 400);
      await savePreferences(c.env.DB, user.id, { ...rest, nickname: cleaned.value });
    }
    return c.json<MeResponse>({ user: await currentUser(c) });
  });

  const signedIn = async (c: Ctx, answer: (me: Me) => Promise<Response>) => {
    const me = await currentUser(c);
    return me ? answer(me) : c.json({ error: "signed_out" }, 401);
  };
  const missing = (c: Ctx) => c.json({ error: "not_found" }, 404);
  const outcome = (c: Ctx, result: Awaited<ReturnType<typeof sendCommand>>) => {
    if (!result) return missing(c);
    return result.ok ? c.json({ game: result.game }) : c.json({ error: result.problem, game: result.game }, 409);
  };

  app.get("/api/ledger", (c) => signedIn(c, async (me) => c.json(await readLedger(c.env.DB, me.admin !== null))));
  app.post("/api/ledger", (c) =>
    signedIn(c, async (me) => {
      const action = LedgerAction.safeParse(await c.req.json().catch(() => null));
      if (!action.success) return c.json({ error: "bad_request" }, 400);
      const result = await theLedger(c.env).act(me.id, action.data);
      return result.ok ? c.json(await readLedger(c.env.DB, me.admin !== null)) : c.json({ error: result.problem }, 409);
    }),
  );

  app.get("/api/members", (c) => signedIn(c, async () => c.json({ members: await listMembers(c.env.DB) })));
  app.get("/api/games/current", (c) => signedIn(c, async (me) => c.json({ game: await currentGame(c.env, me) })));
  app.post("/api/games", (c) =>
    signedIn(c, async (me) => {
      const body = NewGameBody.safeParse(await c.req.json().catch(() => null));
      return body.success ? outcome(c, await startGame(c.env, me, body.data)) : c.json({ error: "bad_request" }, 400);
    }),
  );
  app.get("/api/games/:id", (c) =>
    signedIn(c, async (me) => {
      const game = await readGame(c.env, me, c.req.param("id"));
      return game ? c.json({ game }) : missing(c);
    }),
  );
  app.get("/api/join/:code", (c) =>
    signedIn(c, async () => {
      const code = c.req.param("code").toUpperCase();
      const id = CODE.test(code) ? await findByCode(c.env.DB, code) : null;
      return id ? c.json({ id }) : missing(c);
    }),
  );
  app.get("/api/games/:id/live", (c) => {
    if (!isOwnSocket(c)) return c.json({ error: "wrong_origin" }, 403);
    return signedIn(c, async (me) => (await connect(c.env, me, c.req.param("id"), c.req.raw)) ?? missing(c));
  });
  app.get("/api/screens/:token", async (c) => {
    const token = c.req.param("token");
    return c.json({ game: SCREEN_TOKEN.test(token) ? await readScreen(c.env, token) : null });
  });
  app.post("/api/screens/:token", (c) =>
    signedIn(c, async (me) => {
      const token = c.req.param("token");
      const id = SCREEN_TOKEN.test(token) ? await linkScreen(c.env, me, token) : null;
      return id ? c.json({ id }) : missing(c);
    }),
  );
  app.get("/api/screens/:token/live", async (c) => {
    if (!isOwnSocket(c)) return c.json({ error: "wrong_origin" }, 403);
    return (await connectScreen(c.env, c.req.param("token"), c.req.raw)) ?? missing(c);
  });
  app.get("/api/voice", (c) =>
    signedIn(c, async () => {
      const { TURN_URL: urls, TURN_USERNAME: username, TURN_CREDENTIAL: credential } = c.env;
      const relay = urls && username && credential ? [{ urls, username, credential }] : [];
      return c.json({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }, ...relay] });
    }),
  );
  app.get("/api/games/:id/log", (c) =>
    signedIn(c, async (me) => {
      const entries = await readLog(c.env, me, c.req.param("id"));
      return entries ? c.json({ entries }) : missing(c);
    }),
  );
  app.get("/api/games/:id/hands", (c) =>
    signedIn(c, async (me) => {
      const hands = await readHands(c.env, me, c.req.param("id"));
      return hands ? c.json({ hands }) : missing(c);
    }),
  );
  app.get("/api/games/:id/summary", (c) => signedIn(c, async () => c.json(await readSummary(c.env.DB, c.req.param("id")))));
  app.get("/api/players/:id/stats", (c) => signedIn(c, async (me) => c.json(await readStats(c.env.DB, me, c.req.param("id")))));
  app.post("/api/games/:id/commands", (c) =>
    signedIn(c, async (me) => {
      const body = CommandBody.safeParse(await c.req.json().catch(() => null));
      return body.success ? outcome(c, await sendCommand(c.env, me, c.req.param("id"), body.data)) : c.json({ error: "bad_request" }, 400);
    }),
  );
  app.post("/api/games/:id/takeover", (c) => signedIn(c, async (me) => outcome(c, await takeOver(c.env, me, c.req.param("id")))));

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  return app;
}

function googleClient(c: Ctx): GoogleClient | null {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = c.env;
  if (!id || !secret) return null;
  return { id, secret, redirectUri: `${new URL(c.req.url).origin}/auth/google/callback` };
}

/** Browsers do not apply the usual cross-site rules to live connections, so the origin is checked here. */
const isOwnSocket = (c: Ctx) => c.req.header("upgrade") === "websocket" && c.req.header("origin") === new URL(c.req.url).origin;

function backWith(c: Ctx, problem: SignInProblem) {
  return c.redirect(`/?signin=${problem}`);
}

async function startSession(c: Ctx, who: Identity) {
  setCookie(c, SESSION, await signIn(c.env.DB, who, Date.now()), { ...COOKIE, maxAge: SESSION_SECONDS });
}

async function currentUser(c: Ctx) {
  const token = getCookie(c, SESSION);
  return token ? userForToken(c.env.DB, token, Date.now(), c.env.ADMIN_ID) : null;
}
