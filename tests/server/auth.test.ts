import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env as rawEnv } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app";
import { sha256 } from "../../src/server/bytes";

const env = rawEnv as unknown as PokerWiseEnv & { TEST_MIGRATIONS: D1Migration[] };
const ORIGIN = "https://pokerwise.test";
const CLIENT = "client-for-tests";
const bindings = { DB: env.DB, GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: "not-a-real-secret", ADMIN_EMAILS: "invented.asha@ee.iitr.ac.in" };

let google: { privateKey: CryptoKey; publicKey: CryptoKey };
let stranger: CryptoKey;
beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  google = await generateKeyPair("RS256");
  stranger = (await generateKeyPair("RS256")).privateKey;
});
beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM sessions"), env.DB.prepare("DELETE FROM users")]);
});

const CLAIMS = { sub: "g-1", email: "invented.asha@ee.iitr.ac.in", email_verified: true, hd: "iitr.ac.in", name: "Asha Invented" };

interface Options {
  claims?: Record<string, unknown>;
  key?: CryptoKey;
  state?: string;
  extra?: string;
}

/** Plays both the browser and Google through one complete sign-in. */
async function signIn({ claims = {}, key, state, extra = "&code=abc" }: Options = {}) {
  let idToken = "";
  let tokenRequest: URLSearchParams | undefined;
  const app = createApp(async (url, init) => {
    if (url === "https://oauth2.googleapis.com/token") {
      tokenRequest = new URLSearchParams(init?.body as string);
      return Response.json({ id_token: idToken });
    }
    if (url === "https://www.googleapis.com/oauth2/v3/certs") {
      return Response.json({ keys: [{ ...(await exportJWK(google.publicKey)), kid: "k1", alg: "RS256", use: "sig" }] });
    }
    throw new Error(`unexpected request to ${url}`);
  });
  const start = await app.request(`${ORIGIN}/auth/google`, {}, bindings);
  const asked = new URL(start.headers.get("location")!);
  const pending = start.headers.get("set-cookie")!.split(";")[0]!;
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: "https://accounts.google.com", aud: CLIENT, iat: now, exp: now + 3600, nonce: asked.searchParams.get("nonce"), ...CLAIMS, ...claims };
  idToken = await new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid: "k1" }).sign(key ?? google.privateKey);
  const back = await app.request(
    `${ORIGIN}/auth/google/callback?state=${state ?? asked.searchParams.get("state")}${extra}`,
    { headers: { cookie: pending } },
    bindings,
  );
  const cookies = back.headers.getSetCookie();
  const session = cookies.find((c) => c.startsWith("__Host-session="));
  return { app, start, asked, back, session, cookie: session?.split(";")[0] ?? "", tokenRequest };
}

const me = (app: ReturnType<typeof createApp>, cookie: string, init: RequestInit = {}) =>
  app.request(`${ORIGIN}/api/me`, { ...init, headers: { cookie, origin: ORIGIN, ...(init.headers as Record<string, string>) } }, bindings);
const patch = (body: unknown) => ({ method: "PATCH", body: JSON.stringify(body) });
const count = async (table: string) => (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

describe("Google sign-in", () => {
  it("signs in an IITR account", async () => {
    const { app, asked, back, session, cookie, tokenRequest, start } = await signIn();
    expect(asked.origin + asked.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(asked.searchParams.get("scope")).toBe("openid email profile");
    expect(asked.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/auth/google/callback`);
    expect(asked.searchParams.get("code_challenge")).toBe(await sha256(tokenRequest!.get("code_verifier")!));
    expect(back.headers.get("location")).toBe("/");
    for (const c of [session!, start.headers.get("set-cookie")!]) expect(c).toMatch(/^__Host-.*(?=.*HttpOnly)(?=.*Secure)(?=.*SameSite=Lax)/);

    const { user } = (await (await me(app, cookie)).json()) as { user: Record<string, unknown> };
    expect(user).toMatchObject({ realName: "Asha Invented", nickname: null, theme: "velvet", language: "en", shareStyle: false, avatar: 0, cardBack: 0, admin: null });
    expect(JSON.stringify(user)).not.toContain("g-1");
  });

  it.each<[string, Options, string]>([
    ["a Gmail account", { claims: { email: "invented.asha@gmail.com", hd: undefined } }, "not_iitr"],
    ["an IITR address without hd", { claims: { hd: undefined } }, "hd_mismatch"],
    ["another organisation's hd", { claims: { hd: "example.com" } }, "hd_mismatch"],
    ["an unverified address", { claims: { email_verified: false } }, "unverified"],
    ["a token signed by someone else", { get key() { return stranger; } }, "failed"],
    ["a token for another app", { claims: { aud: "other" } }, "failed"],
    ["a token for several apps", { claims: { aud: [CLIENT, "other"] } }, "failed"],
    ["another issuer", { claims: { iss: "https://evil.example" } }, "failed"],
    ["an expired token", { claims: { exp: 1_700_000_000 } }, "failed"],
    ["a token with no expiry", { claims: { exp: undefined } }, "failed"],
    ["a replayed token", { claims: { nonce: "old" } }, "failed"],
    ["a forged state", { state: "forged" }, "expired"],
    ["a cancelled sign-in", { extra: "&error=access_denied" }, "cancelled"],
  ])("refuses %s", async (_name, options, problem) => {
    const { back, session } = await signIn(options);
    expect(back.headers.get("location")).toBe(`/?signin=${problem}`);
    expect(session).toBeUndefined();
    expect(await count("users")).toBe(0);
    expect(await count("sessions")).toBe(0);
  });

  it("recognises a returning player by Google's sub, not by email", async () => {
    const first = await signIn();
    await me(first.app, first.cookie, patch({ nickname: "Ace" }));
    const again = await signIn({ claims: { email: "invented.asha.new@cs.iitr.ac.in", name: "Asha Renamed" } });
    const { user } = (await (await me(again.app, again.cookie)).json()) as { user: Record<string, unknown> };
    expect(user).toMatchObject({ nickname: "Ace", realName: "Asha Renamed", email: "invented.asha.new@cs.iitr.ac.in" });
    await signIn({ claims: { sub: "g-2" } });
    expect(await count("users")).toBe(2);
  });

  it("recognises the admin by player ID, never by email address", async () => {
    const { app, cookie } = await signIn(); // `bindings` still names this address as an admin, the old way
    const { user } = (await (await me(app, cookie)).json()) as { user: { id: string; admin: unknown } };
    expect(user.admin).toBeNull();
    const response = await app.request(`${ORIGIN}/api/me`, { headers: { cookie } }, { ...bindings, ADMIN_ID: user.id });
    expect(await response.json()).toMatchObject({ user: { admin: "first" } });
  });

  it("says so when Google is not configured", async () => {
    const response = await createApp().request(`${ORIGIN}/auth/google`, {}, { DB: env.DB });
    expect(response.headers.get("location")).toBe("/?signin=not_configured");
  });
});

describe("sessions and profile", () => {
  it("stores only a hash of the session token, and ends it on sign-out", async () => {
    const { app, cookie } = await signIn();
    const token = cookie.split("=")[1]!;
    const row = await env.DB.prepare("SELECT token_hash FROM sessions").first<{ token_hash: string }>();
    expect(row!.token_hash).toBe(await sha256(token));
    await app.request(`${ORIGIN}/auth/signout`, { method: "POST", headers: { cookie, origin: ORIGIN } }, bindings);
    expect(await (await me(app, cookie)).json()).toEqual({ user: null });
  });

  it("ignores an expired or invented session", async () => {
    const { app, cookie } = await signIn();
    expect(await (await me(app, "__Host-session=invented")).json()).toEqual({ user: null });
    await env.DB.prepare("UPDATE sessions SET expires_at = 1").run();
    expect(await (await me(app, cookie)).json()).toEqual({ user: null });
  });

  it("saves what a player may change and refuses the rest", async () => {
    const { app, cookie } = await signIn();
    const ok = await me(app, cookie, patch({ nickname: "  Ace  High ", theme: "neon" }));
    expect(await ok.json()).toMatchObject({ user: { nickname: "Ace High", theme: "neon" } });
    for (const bad of [{ realName: "X" }, { admin: "first" }, { email: "x@ee.iitr.ac.in" }, { theme: "pink" }, { nickname: "a\u202eb" }, { nickname: "a".repeat(21) }, null, []]) {
      expect((await me(app, cookie, patch(bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await (await me(app, cookie)).json()).toMatchObject({ user: { nickname: "Ace High", realName: "Asha Invented" } });
    expect((await me(app, "", patch({ theme: "neon" }))).status).toBe(401);
  });

  it("refuses changes sent from another site", async () => {
    const { app, cookie } = await signIn();
    for (const origin of ["https://evil.example", "null"]) {
      expect((await me(app, cookie, { ...patch({ theme: "neon" }), headers: { origin } })).status).toBe(403);
    }
    expect((await app.request(`${ORIGIN}/auth/signout`, { method: "POST", headers: { cookie } }, bindings)).status).toBe(403);
    expect(await (await me(app, cookie)).json()).toMatchObject({ user: { theme: "velvet" } });
  });

  it("has no fake-player login unless the build flag is on", async () => {
    expect((await createApp().request(`${ORIGIN}/auth/test-login`, {}, bindings)).status).toBe(404);
  });
});
