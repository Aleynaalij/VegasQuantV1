// How often to refresh a sport's FanDuel lines, inside its fixed daily credit budget.
// Spreads the refreshes left today evenly until the last priced tip-off of the ET day, so the
// evening slate still has current prices. Only games a book has priced count: listed games that
// never get odds (early tournament slots, placeholders) must not burn the budget.
export const DAILY_CAP: Record<string, number> = { nhl: 300, ncaab: 50, soccer: 40 }; // mirrors sports_reserve_credits
/** Soccer splits its 40-credit day: 20 for match lines (as before player props) and 20 for props, so
 *  a busy lines morning can never starve the pre-kickoff prop pulls, or the other way round.
 *  NHL (Mike, Dec 11: double the allowance) splits 300: 60 for game lines and 240 for player props.
 *  At 150 shared, lines paced against the whole day and props ran it dry by mid-morning, leaving
 *  the evening slate, when members look, with no current prices. */
export const LINES_CAP: Record<string, number> = { soccer: 20, nhl: 60 };
export const PROP_CAP: Record<string, number> = { soccer: 20, nhl: 240 };
/** Whether a lines refresh fits the sport's lines share (sports without a split use the daily cap). */
export function linesAllowed(sport: string, linesReserved: number, cost: number) {
  const cap = LINES_CAP[sport];
  return cap === undefined || linesReserved + cost <= cap;
}
/** Player markets per event pull. The Odds API bills one credit per market returned. FanDuel posts
 *  no Premier League player markets; DraftKings neither. BetMGM, Caesars, BetRivers and Fanatics
 *  price anytime scorers; BetRivers prices shots on target (probe, Dec 8). */
export const PROP_MARKETS: Record<string, string> = {
  nhl: "player_points,player_goals,player_goal_scorer_anytime",
  soccer: "player_goal_scorer_anytime,player_shots_on_target",
};
export const PROP_COST: Record<string, number> = { nhl: 3, soccer: 2 };
/** Game-line markets per sport; The Odds API charges one credit per market per refresh. NCAAB
 *  totals share the same 50-credit day, so they cost refreshes, not extra credits. */
export const MARKETS: Record<string, string> = { nhl: "h2h,totals", ncaab: "h2h,spreads,totals", soccer: "h2h,totals" };
export const COST: Record<string, number> = { nhl: 2, ncaab: 3, soccer: 2 };
/** With no priced match left today, wait this long: Premier League matches cluster on a few days. */
export const IDLE_INTERVAL: Record<string, number> = { soccer: 8 * 3600000 };
/** Days of fixtures collected ahead (default 7). The soccer desk shows ten: an international break
 *  can push the next Premier League round past a week. ESPN schedules cost no credits. */
export const SCHEDULE_DAYS: Record<string, number> = { soccer: 10 };
export const MIN_INTERVAL = 25 * 60000;
export const MAX_INTERVAL = 3 * 3600000;

type Game = { id: string; start_time: string };

/** New York wall-clock parts for an instant. */
function etParts(t: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(t)).map((x) => [x.type, x.value]),
  );
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}
/** New York's offset from UTC at instant `t`, in ms (negative: EST -5 h, EDT -4 h). */
function etOffset(t: number) {
  const p = etParts(t);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(t / 1000) * 1000;
}

/**
 * UTC milliseconds of the next midnight in America/New_York after `now`. The target is the next ET
 * calendar date, resolved with the offset in force *at that midnight*: on DST switch days the offset
 * at `now` differs from the one at the following midnight.
 */
export function etDayEnd(now: number) {
  const today = etParts(now);
  const wall = Date.UTC(today.y, today.m - 1, today.d + 1); // next ET date, 00:00, as if it were UTC
  let t = wall - etOffset(now);
  for (let i = 0; i < 2; i++) t = wall - etOffset(t); // settle on the offset at the target instant
  return t;
}

/** Credits already reserved today (the reservation counter resets at ET midnight). */
export function reservedToday(settings: { credit_day?: string | null; daily_reserved?: number | null }, now: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  return settings.credit_day === today ? Math.max(0, settings.daily_reserved || 0) : 0;
}

export function linesInterval(o: {
  now: number;
  games: Game[];
  priced: Set<string>;
  cap: number;
  reserved: number;
  cost?: number;
  /** Wait when no priced game is left today (defaults to MAX_INTERVAL). */
  idle?: number;
}) {
  const cost = o.cost ?? 2;
  const end = etDayEnd(o.now);
  const tips = o.games
    .filter((g) => o.priced.has(g.id))
    .map((g) => Date.parse(g.start_time))
    .filter((t) => Number.isFinite(t) && t > o.now && t <= end);
  if (!tips.length) return o.idle ?? MAX_INTERVAL;
  // Keep one refresh in hand for a late line move before the last tip.
  const left = Math.floor((o.cap - o.reserved) / cost) - 1;
  if (left <= 0) return MAX_INTERVAL;
  const span = Math.max(...tips) - o.now;
  return Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, span / left));
}

/**
 * The latest-starting priced game today, as a one-element set (empty when none is priced).
 * Walks tip times from the last one back and stops at the first slot with any market. `probe` asks
 * for one market row among up to 100 game ids, so no result-size limit can hide a priced game.
 */
export async function latestPriced(games: Game[], probe: (ids: string[]) => Promise<string | null>) {
  const slots = new Map<string, string[]>();
  for (const g of games) slots.set(g.start_time, [...(slots.get(g.start_time) || []), g.id]);
  const order = [...slots].sort((a, b) => Date.parse(b[0]) - Date.parse(a[0]));
  for (const [, ids] of order)
    for (let i = 0; i < ids.length; i += 100) {
      const hit = await probe(ids.slice(i, i + 100));
      if (hit) return new Set([hit]);
    }
  return new Set<string>();
}

/**
 * Priced games for pacing, never blocking a refresh: if the market lookup fails, pace against every
 * game today instead. That still spreads the remaining budget (the cap and reservations are untouched)
 * and only spaces refreshes out to the day's last listed tip. The error is returned for logging.
 */
export async function pricedForPacing(games: Game[], probe: (ids: string[]) => Promise<string | null>) {
  try {
    return { priced: await latestPriced(games, probe), error: null as string | null };
  } catch (e) {
    return { priced: new Set(games.map((g) => g.id)), error: String(e instanceof Error ? e.message : e).slice(0, 100) };
  }
}

const H = 3600000;
/**
 * Soccer props are pulled twice per match: once inside 24 hours of kickoff, and once more inside
 * the last 3 hours (team news lands about an hour before). `last` is the previous pull, if any.
 */
export function soccerPropsDue(start: number, now: number, last: number | null) {
  if (!Number.isFinite(start) || start <= now) return false;
  const left = start - now;
  if (left > 24 * H) return false;
  if (last === null || !Number.isFinite(last)) return true;
  return left <= 3 * H && last < start - 3 * H;
}

/**
 * NHL props: every 2 hours inside the last 6 hours before puck drop, every 25 minutes inside the
 * last 2. Before that, one morning pull inside 14 hours of puck drop, so a 7 pm ET slate has
 * prices from about 5 am instead of an empty board until 1 pm (Mike, Dec 9), and one midday pull
 * inside 9 hours (about 10 am ET for a 7 pm game) so the board stays current through the
 * afternoon until the 6-hour window takes over (Mike, Dec 10). A game first pulled inside 9 hours
 * gets no separate midday pull.
 */
export function nhlPropsDue(start: number, now: number, last: number | null) {
  if (!Number.isFinite(start) || start <= now) return false;
  const left = start - now;
  const pulled = last !== null && Number.isFinite(last);
  if (left > 6 * H) {
    if (left > 14 * H) return false;
    if (!pulled) return true;
    return left <= 9 * H && (last as number) < start - 9 * H;
  }
  if (!pulled) return true;
  return now - (last as number) >= (left <= 2 * H ? 25 * 60000 : 2 * H);
}

/** NHL pulls inside the last 2 hours before puck drop come every 25 minutes (a 15-minute cron makes
 *  that every other run), so a game has at most four of them from the 2-hour mark. */
const FINAL_WINDOW = 2 * H;
const FINAL_PULLS = 4;
/** Credits the remaining final-window pulls of today's games still need. */
export function nhlFinalNeed(starts: number[], now: number, cost: number) {
  const end = etDayEnd(now);
  let need = 0;
  for (const s of starts) {
    if (!Number.isFinite(s) || s <= now || s > end) continue;
    const left = s - now;
    need += (left > FINAL_WINDOW ? FINAL_PULLS : Math.ceil(left / (30 * 60000))) * cost;
  }
  return need;
}
/**
 * Pulls before the final window (morning, midday, the 2-hourly ones) only spend credits that the
 * final windows of today's games will not need: on a busy slate the early pulls give way, so every
 * game still has current prices in the two hours before puck drop. Final-window pulls only need
 * the budget itself.
 */
export function nhlPullAffordable(o: {
  start: number;
  now: number;
  cost: number;
  spent: number;
  cap: number;
  starts: number[];
}) {
  if (o.spent + o.cost > o.cap) return false;
  if (o.start - o.now <= FINAL_WINDOW) return true;
  return o.spent + o.cost + nhlFinalNeed(o.starts, o.now, o.cost) <= o.cap;
}

/** Credits soccer props used today (ET), kept in the props cache under one reserved key. */
export const PROP_LEDGER = "_credits";
export function propCreditsToday(cache: Record<string, unknown>, now: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  const l = cache[PROP_LEDGER] as { day?: unknown; used?: unknown } | undefined;
  return l && l.day === today && Number.isInteger(l.used) && (l.used as number) > 0 ? (l.used as number) : 0;
}
export function spendPropCredits(cache: Record<string, unknown>, now: number, cost: number) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
  cache[PROP_LEDGER] = { day, used: propCreditsToday(cache, now) + cost };
}
/** Drop pull times for matches long gone so the cache stays small. */
export function prunePropCache(cache: Record<string, unknown>, now: number) {
  for (const [k, v] of Object.entries(cache))
    if (k !== PROP_LEDGER && !(typeof v === "string" && now - Date.parse(v) < 4 * 24 * H)) delete cache[k];
  return cache;
}
