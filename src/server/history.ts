import type { Me } from "../shared/api";
import type { GameSummary, HandRecord, PlayerStats } from "../shared/games";
import { awardsFor, styleOf, type Tallies, type Tally } from "../stats/tally";
import { playedIn } from "./games";

/** The hands of a game, for the people who played it. Others could otherwise work out private playing styles. */
export async function readHands(env: PokerWiseEnv, me: Me, id: string): Promise<HandRecord[] | null> {
  if (!(await playedIn(env.DB, me, id))) return null;
  const { results } = await env.DB.prepare("SELECT body FROM hands WHERE game_id = ? ORDER BY number").bind(id).all<{ body: string }>();
  return results.map((r) => JSON.parse(r.body) as HandRecord);
}

export async function readSummary(db: D1Database, id: string): Promise<GameSummary> {
  const game = await db.prepare("SELECT result FROM games WHERE id = ?").bind(id).first<{ result: string | null }>();
  if (!game?.result) return { hands: 0, biggestPot: 0, awards: [] };
  const { results } = await db.prepare("SELECT user_id, body FROM game_stats WHERE game_id = ?").bind(id).all<{ user_id: string; body: string }>();
  const result = JSON.parse(game.result) as { hands: number; buyIn?: number; tournament?: boolean; players: { id: string; stack: number; boughtIn: number }[] };
  const tallies: Tallies = Object.fromEntries(results.map((r) => [r.user_id, JSON.parse(r.body) as Tally]));
  const nets = Object.fromEntries(result.players.map((p) => [p.id, p.stack - p.boughtIn]));
  return { hands: result.hands, biggestPot: Math.max(0, ...Object.values(tallies).map((t) => t.biggestWin)), awards: awardsFor(tallies, nets, result.tournament ? Infinity : (result.buyIn ?? 500)) };
}

export async function readStats(db: D1Database, me: Me, player: string): Promise<PlayerStats> {
  const [{ results }, user] = await Promise.all([
    db.prepare("SELECT body FROM game_stats WHERE user_id = ?").bind(player).all<{ body: string }>(),
    db.prepare("SELECT share_style FROM users WHERE id = ?").bind(player).first<{ share_style: number }>(),
  ]);
  const tallies = results.map((r) => JSON.parse(r.body) as Tally);
  const visible = player === me.id || user?.share_style === 1;
  return { biggestPot: Math.max(0, ...tallies.map((t) => t.biggestWin)), style: visible ? styleOf(tallies) : null };
}
