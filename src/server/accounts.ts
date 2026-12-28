import { DEFAULT_LANGUAGE, DEFAULT_THEME, THEMES, type Theme } from "../shared/config";
import type { Me } from "../shared/api";
import { randomToken, sha256 } from "./bytes";

export const SESSION_SECONDS = 60 * 24 * 60 * 60;

interface UserRow {
  id: string;
  email: string;
  real_name: string;
  nickname: string | null;
  theme: string;
  language: string;
}

export interface Identity {
  sub: string;
  email: string;
  name: string;
}

/** Finds the player by Google's `sub`. Name and email follow Google; everything else is the player's own. */
export async function signIn(db: D1Database, who: Identity, now: number): Promise<string> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, google_sub, email, real_name, theme, language, created_at, last_login_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
       ON CONFLICT (google_sub) DO UPDATE SET email = ?3, real_name = ?4, last_login_at = ?7
       RETURNING id`,
    )
    .bind(crypto.randomUUID(), who.sub, who.email.toLowerCase(), who.name, DEFAULT_THEME, DEFAULT_LANGUAGE, now)
    .first<{ id: string }>();
  if (!row) throw new Error("user was not saved");

  const token = randomToken();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    db
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token), row.id, now, now + SESSION_SECONDS * 1000),
  ]);
  return token;
}

export async function signOut(db: D1Database, token: string): Promise<void> {
  await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}

export async function userForToken(db: D1Database, token: string, now: number, adminEmails: string | undefined): Promise<Me | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.real_name, u.nickname, u.theme, u.language
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(await sha256(token), now)
    .first<UserRow>();
  if (!row) return null;
  return {
    id: row.id,
    realName: row.real_name,
    nickname: row.nickname,
    email: row.email,
    theme: THEMES.includes(row.theme as Theme) ? (row.theme as Theme) : DEFAULT_THEME,
    language: row.language,
    isAdmin: isAdminEmail(row.email, adminEmails),
  };
}

export function isAdminEmail(email: string, adminEmails: string | undefined): boolean {
  return (adminEmails ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

export interface Preferences {
  nickname?: string | null | undefined;
  theme?: Theme | undefined;
  language?: string | undefined;
}

export async function savePreferences(db: D1Database, userId: string, p: Preferences): Promise<void> {
  const columns = (["nickname", "theme", "language"] as const).filter((c) => p[c] !== undefined);
  if (columns.length === 0) return;
  await db
    .prepare(`UPDATE users SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
    .bind(...columns.map((c) => p[c] ?? null), userId)
    .run();
}
