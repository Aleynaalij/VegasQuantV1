/**
 * Every line the books post on a fight, side by side: the latest snapshot per book and market from
 * fight_quotes, the best price for each outcome, and, for two-way markets, the books' consensus
 * no-vig probability so a price above the market shows as such. Prices, not picks.
 */

export type FightOutcome = {
  name: string;
  description?: string | null;
  point?: number | null;
  price: number;
};
export type FightQuoteRow = {
  bout_id: string;
  book: string;
  market: string;
  observed_at: string;
  payload: { outcomes?: FightOutcome[] };
};
export type LineRow = {
  key: string;
  label: string;
  point: number | null;
  best: { price: number; books: string[] };
  /** Every book's price for this outcome, best first. */
  prices: { book: string; price: number }[];
  /** Consensus no-vig probability (two-way markets with two or more complete books). */
  fair: number | null;
  /** Expected return of the best price at the fair probability, e.g. 0.031 for +3.1%. */
  value: number | null;
};
export type MarketBoard = {
  market: string;
  label: string;
  books: string[];
  observedAt: string;
  rows: LineRow[];
};

/** How long a book's snapshot counts as current on the board. */
export const FIGHT_QUOTES_MAX_AGE = 2 * 3600000;

const LABELS: Record<string, string> = {
  h2h: "Moneyline",
  method_and_round: "Method and round",
  fight_distance: "Goes the distance",
  fight_outcome: "Fight outcome",
  fight_time_minutes: "Fight time (minutes)",
  player_finish: "Wins by finish",
  player_knockout_win: "Wins by KO/TKO",
  player_submission_win: "Wins by submission",
  player_significant_strikes: "Significant strikes",
  method_of_victory: "Method of victory",
  fight_result_method: "Method of victory",
  totals: "Total rounds",
  total_rounds: "Total rounds",
  alternate_total_rounds: "Total rounds (alternate)",
  round_betting: "Round betting",
  fight_result_round: "Round betting",
  goes_the_distance: "Goes the distance",
  fight_goes_distance: "Goes the distance",
  fight_to_go_the_distance: "Goes the distance",
  inside_the_distance: "Wins inside the distance",
  win_inside_distance: "Wins inside the distance",
  double_chance: "Double chance",
  draw_no_bet: "Draw no bet",
};
const ORDER = [
  "Moneyline",
  "Method of victory",
  "Fight outcome",
  "Method and round",
  "Wins by finish",
  "Wins by KO/TKO",
  "Wins by submission",
  "Total rounds",
  "Total rounds (alternate)",
  "Goes the distance",
  "Wins inside the distance",
  "Fight time (minutes)",
  "Round betting",
  "Significant strikes",
];

export function marketLabel(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/^(fight|mma|boxing)_/, "")
    .replace(/_/g, " ")
    .trim();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

export const implied = (price: number) =>
  price > 0 ? 100 / (price + 100) : -price / (-price + 100);
export const decimal = (price: number) =>
  price > 0 ? 1 + price / 100 : 1 + 100 / -price;
const validPrice = (p: unknown): p is number =>
  typeof p === "number" &&
  Number.isInteger(p) &&
  Math.abs(p) >= 100 &&
  Math.abs(p) <= 100000;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9.+-]+/g, " ")
    .trim();

const outcomeLabel = (o: FightOutcome) => {
  const d = o.description?.trim();
  return d && fold(d) !== fold(o.name) ? `${o.name} · ${d}` : o.name;
};
const outcomeKey = (o: FightOutcome) =>
  `${fold(o.name)}|${fold(o.description ?? "")}|${o.point ?? ""}`;

/** The latest snapshot per book and market, within the freshness window. */
function latest(rows: FightQuoteRow[], now: number) {
  const seen = new Map<string, FightQuoteRow>();
  for (const r of rows) {
    const at = Date.parse(r.observed_at);
    if (
      !Number.isFinite(at) ||
      at > now + 300000 ||
      now - at > FIGHT_QUOTES_MAX_AGE
    )
      continue;
    const k = `${r.book}|${r.market}`;
    const prev = seen.get(k);
    if (!prev || Date.parse(prev.observed_at) < at) seen.set(k, r);
  }
  return [...seen.values()];
}

/** One bout's markets, Moneyline first, every outcome with its best price and every book's price. */
export function fightBoard(
  rows: FightQuoteRow[],
  boutId: string,
  now: number,
): MarketBoard[] {
  const byMarket = new Map<string, FightQuoteRow[]>();
  for (const r of latest(
    rows.filter((r) => r.bout_id === boutId),
    now,
  )) {
    const list = byMarket.get(r.market) ?? [];
    list.push(r);
    byMarket.set(r.market, list);
  }
  const boards: MarketBoard[] = [];
  for (const [market, snaps] of byMarket) {
    const lines = new Map<string, LineRow>();
    // Per book, the outcomes of a two-way market, for the no-vig consensus.
    const pairs: { book: string; keys: string[]; probs: number[] }[] = [];
    for (const s of snaps) {
      const outs = (
        Array.isArray(s.payload?.outcomes) ? s.payload.outcomes : []
      ).filter(
        (o) =>
          o &&
          typeof o.name === "string" &&
          o.name.trim() &&
          validPrice(o.price),
      );
      const keys: string[] = [];
      for (const o of outs) {
        const key = outcomeKey(o);
        if (keys.includes(key)) continue;
        keys.push(key);
        const row = lines.get(key) ?? {
          key,
          label: outcomeLabel(o),
          point: typeof o.point === "number" ? o.point : null,
          best: { price: o.price, books: [] },
          prices: [],
          fair: null,
          value: null,
        };
        row.prices.push({ book: s.book, price: o.price });
        lines.set(key, row);
      }
      if (keys.length === 2) {
        const ps = keys.map((k) =>
          implied(outs.find((o) => outcomeKey(o) === k)!.price),
        );
        pairs.push({ book: s.book, keys, probs: ps });
      }
    }
    for (const row of lines.values()) {
      row.prices.sort(
        (a, b) =>
          decimal(b.price) - decimal(a.price) || a.book.localeCompare(b.book),
      );
      const top = row.prices[0].price;
      row.best = {
        price: top,
        books: row.prices.filter((p) => p.price === top).map((p) => p.book),
      };
    }
    // Consensus fair probability: average of each book's own no-vig split, only when every
    // contributing book prices the same two outcomes and the market has exactly those two.
    if (lines.size === 2 && pairs.length >= 2) {
      const [a, b] = [...lines.keys()];
      const fairs = pairs
        .filter((p) => p.keys.includes(a) && p.keys.includes(b))
        .map((p) => {
          const pa = p.probs[p.keys.indexOf(a)];
          const pb = p.probs[p.keys.indexOf(b)];
          return pa / (pa + pb);
        });
      if (fairs.length >= 2) {
        const fa = fairs.reduce((x, y) => x + y, 0) / fairs.length;
        for (const [k, f] of [
          [a, fa],
          [b, 1 - fa],
        ] as const) {
          const row = lines.get(k)!;
          row.fair = f;
          row.value = f * decimal(row.best.price) - 1;
        }
      }
    }
    const rowsOut = [...lines.values()].sort(
      (x, y) =>
        (x.point ?? 0) - (y.point ?? 0) ||
        decimal(x.best.price) - decimal(y.best.price),
    );
    boards.push({
      market,
      label: marketLabel(market),
      books: [...new Set(snaps.map((s) => s.book))].sort(),
      observedAt: snaps
        .map((s) => s.observed_at)
        .sort()
        .at(-1)!,
      rows: rowsOut,
    });
  }
  const rank = (l: string) => {
    const i = ORDER.indexOf(l);
    return i < 0 ? ORDER.length : i;
  };
  return boards.sort(
    (x, y) => rank(x.label) - rank(y.label) || x.label.localeCompare(y.label),
  );
}

/** The moneyline price for one fighter on a board, matched by name. */
export function moneylineFor(
  boards: MarketBoard[],
  name: string,
): LineRow | null {
  const ml = boards.find((b) => b.market === "h2h");
  if (!ml) return null;
  const f = fold(name);
  const last = f.split(" ").at(-1) ?? f;
  return (
    ml.rows.find((r) => fold(r.label) === f) ??
    (ml.rows.filter((r) => fold(r.label).split(" ").at(-1) === last).length ===
    1
      ? ml.rows.find((r) => fold(r.label).split(" ").at(-1) === last)!
      : null)
  );
}

export const american = (p: number) => (p > 0 ? `+${p}` : String(p));
