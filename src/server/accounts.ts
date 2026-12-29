import { DEFAULT_LANGUAGE, DEFAULT_THEME, THEMES, type Theme } from "../shared/config";
import type { EntryOf } from "../ledger/types";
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
  backup: string | null;
  share_style: number;
  avatar: number;
  card_back: number;
}

export interface Identity {
  /** Only invented test players have a fixed id. */
  id?: string;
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
    .bind(who.id ?? crypto.randomUUID(), who.sub, who.email.toLowerCase(), who.name, DEFAULT_THEME, DEFAULT_LANGUAGE, now)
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

export async function userForToken(db: D1Database, token: string, now: number, firstAdmin: string | undefined): Promise<Me | null> {
  // Admins are recognised by player ID. Email addresses follow a pattern, so they decide nothing here.
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.real_name, u.nickname, u.theme, u.language, u.share_style, u.avatar, u.card_back,
         (SELECT body FROM ledger_entries WHERE type = 'backup_admin' ORDER BY seq DESC LIMIT 1) AS backup
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(await sha256(token), now)
    .first<UserRow>();
  if (!row) return null;
  const backup = row.backup ? (JSON.parse(row.backup) as EntryOf<"backup_admin">).person : null;
  return {
    id: row.id,
    realName: row.real_name,
    nickname: row.nickname,
    email: row.email,
    theme: THEMES.includes(row.theme as Theme) ? (row.theme as Theme) : DEFAULT_THEME,
    language: row.language,
    shareStyle: row.share_style === 1,
    avatar: row.avatar,
    cardBack: row.card_back,
    admin: row.id === firstAdmin ? "first" : row.id === backup?.id ? "backup" : null,
  };
}

export interface Preferences {
  nickname?: string | null | undefined;
  theme?: Theme | undefined;
  language?: string | undefined;
  shareStyle?: boolean | undefined;
  avatar?: number | undefined;
  cardBack?: number | undefined;
}

export async function savePreferences(db: D1Database, userId: string, p: Preferences): Promise<void> {
  const values = { nickname: p.nickname, theme: p.theme, language: p.language, share_style: p.shareStyle === undefined ? undefined : Number(p.shareStyle), avatar: p.avatar, card_back: p.cardBack };
  const changes = Object.entries(values).filter(([, value]) => value !== undefined);
  if (changes.length === 0) return;
  await db
    .prepare(`UPDATE users SET ${changes.map(([column]) => `${column} = ?`).join(", ")} WHERE id = ?`)
    .bind(...changes.map(([, value]) => value ?? null), userId)
    .run();
}
