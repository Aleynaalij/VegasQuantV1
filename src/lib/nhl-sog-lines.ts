/**
 * FanDuel's current shots-on-goal line per skater, for the card beside VQ's projected shots.
 * Built from the same Build a Lay reader as Save, so a line shows here only when Save would take
 * it: both sides current, from FanDuel's newest pull for that game, unambiguous, before puck drop.
 * A skater with two different current lines in one game shows none.
 */
import { nhlBuilderMarkets } from "./builder-markets";
import { playerKey } from "./nhl-projection";
import type { SportPage } from "./sport-contract";

export type SogLine = {
  line: number;
  over: number;
  under: number;
  /** Epoch ms after which the line is no longer current. */
  until: number;
};

export function nhlSogLines(page: SportPage | null | undefined, now: number) {
  const out = new Map<string, SogLine | null>();
  if (!page) return new Map<string, SogLine>();
  for (const leg of nhlBuilderMarkets(page, now)) {
    if (leg.stat !== "SOG" || leg.over === null || leg.under === null) continue;
    const gameId = leg.key.split("|")[0];
    const until = Date.parse(leg.expiresAt ?? "");
    if (!gameId || !Number.isFinite(until)) continue;
    const key = `${gameId}:${playerKey(leg.player)}`;
    if (out.has(key)) {
      out.set(key, null);
      continue;
    }
    out.set(key, { line: leg.line, over: leg.over, under: leg.under, until });
  }
  const lines = new Map<string, SogLine>();
  for (const [k, v] of out) if (v) lines.set(k, v);
  return lines;
}

/**
 * The current line for one card, or null. FanDuel names the player only, so the line is tied to
 * the card only when exactly one skater in that game's roster (`rosterCounts`) has the name: two
 * same-name skaters, or no roster read yet, show no line on either card.
 */
export const sogLineFor = (
  lines: Map<string, SogLine>,
  roster: Map<string, number>,
  gameId: string,
  player: string,
  now: number,
) => {
  const key = `${gameId}:${playerKey(player)}`;
  if (roster.get(key) !== 1) return null;
  const l = lines.get(key);
  return l && l.until > now ? l : null;
};
