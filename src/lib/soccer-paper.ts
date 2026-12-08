/** Private over/under paper-trading log: row shape and the record shown to admins. */
export type PaperTrade = {
  game_id: string;
  kickoff: string;
  home: string;
  away: string;
  logged_at: string;
  lineups_confirmed: boolean;
  home_missing: number | null;
  away_missing: number | null;
  lam_home: number;
  lam_away: number;
  p_over: number;
  line: number;
  prices: { book: string; over: number; under: number; observed_at?: string }[];
  ref_book: string | null;
  ref_over: number | null;
  ref_under: number | null;
  pick: "over" | "under" | null;
  edge: number | null;
  result: "over" | "under" | null;
  hg: number | null;
  ag: number | null;
  profit: number | null;
  graded_at: string | null;
};

const implied = (american: number) => (american > 0 ? 100 / (american + 100) : -american / (-american + 100));

/** The reference book's over chance with its margin removed, or null without both prices. */
export function marketOver(t: Pick<PaperTrade, "ref_over" | "ref_under">) {
  if (t.ref_over === null || t.ref_under === null) return null;
  const o = implied(t.ref_over), u = implied(t.ref_under);
  return o / (o + u);
}

export type RecordRow = Pick<PaperTrade, "p_over" | "ref_over" | "ref_under" | "pick" | "result" | "profit">;

/**
 * Picks record at 1 unit, plus the honest test: over/under log loss of the model against the
 * reference book (margin removed) on every graded match where both exist.
 */
export function paperRecord(trades: RecordRow[]) {
  const picks = trades.filter((t) => t.pick);
  const graded = picks.filter((t) => t.profit !== null);
  const units = graded.reduce((s, t) => s + t.profit!, 0);
  const wins = graded.filter((t) => t.profit! > 0).length;
  let model = 0, market = 0, n = 0;
  for (const t of trades) {
    const m = marketOver(t);
    if (!t.result || m === null) continue;
    const y = t.result === "over";
    model -= Math.log(y ? t.p_over : 1 - t.p_over);
    market -= Math.log(y ? m : 1 - m);
    n++;
  }
  return {
    logged: trades.length,
    picks: picks.length,
    pending: picks.length - graded.length,
    wins,
    losses: graded.length - wins,
    units,
    roi: graded.length ? units / graded.length : null,
    logLoss: n ? { matches: n, model: model / n, market: market / n } : null,
  };
}

export const american = (n: number | null) => (n === null ? "—" : n > 0 ? `+${n}` : String(n));
