import { createRemoteJWKSet, customFetch, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { z } from "zod";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const KEYS = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface GoogleClient {
  id: string;
  secret: string;
  redirectUri: string;
}

export function authorizeUrl(client: GoogleClient, p: { state: string; nonce: string; challenge: string }): string {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: client.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

export function googleKeys(fetcher: Fetch): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(KEYS), { [customFetch]: (url, init) => fetcher(url, init as RequestInit) });
}

const TokenResponse = z.object({ id_token: z.string() });

export async function exchangeCode(fetcher: Fetch, client: GoogleClient, code: string, verifier: string): Promise<string> {
  const response = await fetcher(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: client.redirectUri,
      code,
      code_verifier: verifier,
    }).toString(),
  });
  if (!response.ok) throw new Error(`Google token endpoint answered ${response.status}`);
  return TokenResponse.parse(await response.json()).id_token;
}

/** Checks signature, aud, iss, exp and nonce. Eligibility is a separate step. */
export async function verifyIdToken(token: string, keys: JWTVerifyGetKey, clientId: string, nonce: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ["RS256"],
    audience: clientId,
    issuer: ISSUERS,
    requiredClaims: ["exp", "iat", "sub", "nonce"],
  });
  // A token meant for several audiences is not one we asked for.
  if (payload.aud !== clientId) throw new Error("unexpected audience list");
  if (payload.nonce !== nonce) throw new Error("nonce mismatch");
  return payload;
}
