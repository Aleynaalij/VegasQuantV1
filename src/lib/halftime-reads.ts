/**
 * Halftime reads (the 6-leg cards of Nov 29–30, 2026, made a product). For each player prop: what
 * he has, what the pregame line expected him to add over the time left, and the live line worth
 * taking. Pace from the pregame line, not a model: the book's own pregame number is the best
 * cheap estimate of his per-game rate, and the game clock says how much of it is left.
 *
 *   projected = current + pregame line × share of regulation left
 *   take the over when the live line ≤ projected − buffer (buffer: 8% of the line, at least one unit)
 *
 * Pure. The hub pairs this with the live summary (src/lib/live-game.ts).
 */
import { nameKey } from "./nba-research-tab";
import type { PlayerNumbers } from "./live-game";

/** Prop markets the reads understand, keyed by the feeds' market names. */
export const READ_MARKETS: Record<string, { field: keyof PlayerNumbers; label: string }> = {
  player_points: { field: "points", label: "Points" },
  player_rebounds: { field: "rebounds", label: "Rebounds" },
  player_assists: { field: "assists", label: "Assists" },
  player_threes: { field: "threes", label: "3-pointers" },
  player_pass_yds: { field: "passYds", label: "Passing yards" },
  player_rush_yds: { field: "rushYds", label: "Rushing yards" },
  player_reception_yds: { field: "recYds", label: "Receiving yards" },
  player_receptions: { field: "receptions", label: "Receptions" },
  player_goals: { field: "goals", label: "Goals" },
  player_shots_on_goal: { field: "shots", label: "Shots on goal" },
};

export type PregameLine = {
  player: string;
  market: string;
  line: number;
  /** Over price, American, when known. */
  price?: number | null;
};

export type Read = {
  player: string;
  team: string;
  market: string;
  label: string;
  current: number;
  pregame: number;
  projected: number;
  /** Take the over only when the live line is at or below this (a .5 line). */
  takeAtOrBelow: number;
  /** Projected finish over the pregame line, as a share of the line: how far ahead of pace. */
  pace: number;
  /** He has already cleared the pregame line. */
  cleared: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The highest .5 line at or below `x`. */
export function halfLineAtOrBelow(x: number) {
  return Math.floor(x - 0.5) + 0.5;
}

/**
 * Reads for every pregame line whose player has numbers in the live box. `remaining` is the share
 * of regulation left (0–1); with none left, or before the game, there is nothing to read.
 */
export function halftimeReads(
  players: PlayerNumbers[],
  lines: PregameLine[],
  remaining: number | null,
): Read[] {
  if (remaining == null || remaining <= 0 || remaining >= 1) return [];
  const byName = new Map(players.map((p) => [nameKey(p.name), p]));
  const seen = new Set<string>();
  const out: Read[] = [];
  for (const l of lines) {
    const market = READ_MARKETS[l.market];
    if (!market || !(l.line > 0)) continue;
    const p = byName.get(nameKey(l.player));
    const current = p?.[market.field];
    if (!p || typeof current !== "number") continue;
    const key = `${nameKey(l.player)}|${l.market}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const projected = current + l.line * remaining;
    const buffer = Math.max(1, l.line * 0.08);
    out.push({
      player: p.name,
      team: p.team,
      market: l.market,
      label: market.label,
      current,
      pregame: l.line,
      projected: round1(projected),
      takeAtOrBelow: halfLineAtOrBelow(projected - buffer),
      pace: Math.round(((projected - l.line) / l.line) * 100) / 100,
      cleared: current > l.line,
    });
  }
  return out.sort((a, b) => b.pace - a.pace || a.player.localeCompare(b.player));
}

/** American odds → decimal. */
export const decimalOdds = (american: number) =>
  american > 0 ? 1 + american / 100 : 1 + 100 / Math.abs(american);

/** Combined American price of independent legs (a same-game parlay prices lower). */
export function parlayPrice(americans: number[]): number | null {
  if (!americans.length || americans.some((a) => !Number.isFinite(a) || Math.abs(a) < 100)) return null;
  const d = americans.reduce((p, a) => p * decimalOdds(a), 1);
  return d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / (d - 1));
}
