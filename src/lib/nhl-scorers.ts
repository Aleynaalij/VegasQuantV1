/**
 * NHL anytime goal scorer research rows from public.nhl_scorer_board: FanDuel's price beside his
 * recorded season. FanDuel quotes only the "Yes" side, so its implied chance still holds the book's
 * margin; it is shown as such, never as a fair price.
 */
export type ScorerRow = {
  game_id: string;
  start_time: string;
  away: string;
  home: string;
  player: string;
  odds: number;
  observed_at: string;
  expires_at?: string;
  in_latest_snapshot?: boolean;
  athlete_id: string | null;
  team_abbr: string | null;
  gp: number | null;
  scored: number | null;
  goals: number | null;
  l10_gp: number | null;
  l10_scored: number | null;
  toi: number | null;
};

/** American odds to implied chance in percent, margin included. */
export const implied = (odds: number) =>
  Math.round((odds > 0 ? 100 / (odds + 100) : -odds / (-odds + 100)) * 1000) /
  10;

/** Fewer recorded games than this and the rate is flagged as a small sample. */
export const SMALL = 10;

export type ScorerRead = ScorerRow & {
  implied: number;
  /** Share of his recorded games with a goal, in percent; null with no recorded games. */
  rate: number | null;
  /** rate minus implied, in percentage points. */
  gap: number | null;
  small: boolean;
};
export function scorerReads(rows: ScorerRow[]): ScorerRead[] {
  return rows.map((r) => {
    const rate =
      r.gp && r.scored != null
        ? Math.round((r.scored / r.gp) * 1000) / 10
        : null;
    const imp = implied(r.odds);
    return {
      ...r,
      implied: imp,
      rate,
      gap: rate == null ? null : Math.round((rate - imp) * 10) / 10,
      small: (r.gp ?? 0) < SMALL,
    };
  });
}

/** Games in start order, each with its players by shortest price first. */
export function byGame(reads: ScorerRead[]) {
  const games = new Map<string, ScorerRead[]>();
  for (const r of [...reads].sort(
    (a, b) => a.start_time.localeCompare(b.start_time) || a.odds - b.odds,
  ))
    games.set(r.game_id, [...(games.get(r.game_id) || []), r]);
  return [...games.values()];
}

// Pilot cutoff for an observed price. A scheduled puck drop always closes it sooner.
export const SCORER_PRICE_MAX_AGE_MS = 30 * 60 * 1000;

export function scorerQuoteDeadline(
  row: ScorerRow,
  now: number,
): number | null {
  if (row.in_latest_snapshot !== true || !row.expires_at) return null;
  const observed = Date.parse(row.observed_at);
  const start = Date.parse(row.start_time);
  const deadline = Math.min(
    Date.parse(row.expires_at),
    observed + SCORER_PRICE_MAX_AGE_MS,
    start,
  );
  return observed <= now && now < deadline ? deadline : null;
}

export type ScorerBoardState = {
  rows: ScorerRead[] | null;
  failed: boolean;
};

export function receiveScorerBoard(
  previous: ScorerBoardState,
  rows: ScorerRow[] | null,
): ScorerBoardState {
  if (rows === null)
    return previous.failed ? previous : { ...previous, failed: true };
  return { rows: scorerReads(rows), failed: false };
}
