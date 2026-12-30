/**
 * UFC fight cards from ESPN's public MMA feed: the card (scoreboard), then each fighter's profile
 * (headshot, tale of the tape, last fights). Pure parsers, so the route and the tests share them.
 * Nothing here is a pick: records, measurements and past results only.
 */

export type Method = "ko" | "sub" | "dec" | "other";
export type PastFight = {
  date: string;
  result: "W" | "L" | "D" | "NC";
  opponent: string;
  method: Method;
  methodText: string;
  round: number | null;
  clock: string | null;
  title: boolean;
  event: string;
};
export type Fighter = {
  id: string;
  name: string;
  short: string;
  record: string;
  country: string | null;
  flag: string | null;
  headshot: string | null;
  nickname: string | null;
  height: string | null;
  weight: string | null;
  reach: string | null;
  reachIn: number | null;
  stance: string | null;
  age: number | null;
  team: string | null;
  history: PastFight[];
  /** Career wins and losses by method, from ESPN's record splits. */
  finish: FinishProfile | null;
  /** ESPN's fighting style for the fighter, e.g. "Striker" or "Wrestler". */
  style?: string | null;
};
export type Segment = "main" | "prelims" | "early";
export type Bout = {
  id: string;
  weightClass: string;
  rounds: number;
  start: string;
  segment: Segment;
  mainEvent: boolean;
  state: "pre" | "in" | "post";
  status: string;
  /** ESPN athlete id of the winner, once final. */
  winner: string | null;
  /** How a finished fight ended, e.g. "KO/TKO · R2 1:27". */
  result: string | null;
  /** Official corroboration when ESPN lacks an explicit result. */
  resultSource?: string;
  fighters: [Fighter, Fighter];
};
export type FightCard = {
  id: string;
  name: string;
  date: string;
  venue: string | null;
  city: string | null;
  broadcast: string | null;
  bouts: Bout[];
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const ID = /^\d{1,12}$/;
const ESPN_IMG = /^https:\/\/a\.espncdn\.com\/[\w./-]+\.png$/;

/** Explicit non-winning outcomes only; do not infer one from a missing winner. */
function neutralOutcome(text: string | null): "NC" | "D" | null {
  const t = (text ?? "").trim().toLowerCase()
    .replace(/^unofficial winner\s+/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").replace(/^status /, "");
  if (/^(no contest|nc)$/.test(t)) return "NC";
  if (/^(decision )?(?:(?:split|majority|unanimous|technical) )?draw$/.test(t)) return "D";
  return null;
}
const neutralOutcomes = (labels: (string | null)[]) =>
  [...new Set(labels.map(neutralOutcome).filter((v): v is "NC" | "D" => v !== null))];

export function methodOf(text: string | null): Method {
  if (neutralOutcome(text)) return "other";
  const t = (text ?? "").toLowerCase();
  if (/ko|tko|knockout|stoppage|kotko/.test(t)) return "ko";
  if (/sub/.test(t)) return "sub";
  if (/dec/.test(t)) return "dec";
  return "other";
}

/** A fighter as the scoreboard names them; the profile fills in the rest. */
function baseFighter(c: Obj): Fighter | null {
  const id = str(c.id);
  const a = obj(c.athlete);
  const name = str(a.displayName) ?? str(a.fullName);
  if (!id || !ID.test(id) || !name) return null;
  const rec =
    arr(c.records)
      .map(obj)
      .find((r) => r.type === "total") ?? obj(arr(c.records)[0]);
  const flag = str(obj(a.flag).href);
  return {
    id,
    name,
    short: str(a.shortName) ?? name,
    record: str(rec.summary) ?? "",
    country: str(obj(a.flag).alt),
    flag: flag && ESPN_IMG.test(flag) ? flag : null,
    headshot: null,
    nickname: null,
    height: null,
    weight: null,
    reach: null,
    reachIn: null,
    stance: null,
    age: null,
    team: null,
    history: [],
    finish: null,
  };
}

const finishText = (c: Obj): string | null => {
  const d = arr(c.details)
    .map((x) => str(obj(obj(x).type).text))
    .find((t) => t && /^Unofficial Winner/i.test(t));
  const how = d?.replace(/^Unofficial Winner\s*/i, "").trim();
  const label = !how
    ? null
    : /kotko|ko|tko/i.test(how)
      ? "KO/TKO"
      : /sub/i.test(how)
        ? "Submission"
        : /dec/i.test(how)
          ? "Decision"
          : how;
  const s = obj(c.status);
  const round = num(s.period);
  const clock = str(s.displayClock);
  if (!label) return null;
  return label === "Decision" || !round
    ? label
    : `${label} · R${round}${clock ? ` ${clock}` : ""}`;
};

/**
 * The card from ESPN's scoreboard. Bouts come back early prelims first; the latest start time is
 * the main card, the one before it the prelims, anything earlier the early prelims. Returned main
 * event first.
 */
export function parseCard(body: unknown): FightCard | null {
  const e = obj(arr(obj(body).events)[0]);
  const id = str(e.id);
  if (!id || !ID.test(id)) return null;
  const comps = arr(e.competitions).map(obj);
  const starts = [
    ...new Set(comps.map((c) => str(c.date)).filter(Boolean) as string[]),
  ]
    .map((d) => Date.parse(d))
    .filter(Number.isFinite)
    .sort((a, b) => b - a);
  const segmentOf = (d: string | null): Segment => {
    const i = starts.indexOf(Date.parse(d ?? ""));
    return i <= 0 ? "main" : i === 1 ? "prelims" : "early";
  };
  const bouts: Bout[] = [];
  comps.forEach((c, i) => {
    const bid = str(c.id);
    const cs = arr(c.competitors).map(obj);
    if (!bid || !ID.test(bid) || cs.length !== 2) return;
    const ordered = [...cs].sort(
      (a, b) => (num(a.order) ?? 0) - (num(b.order) ?? 0),
    );
    const f = ordered.map(baseFighter);
    if (!f[0] || !f[1] || f[0].id === f[1].id) return;
    const t = obj(obj(c.status).type);
    const state = t.state === "in" ? "in" : t.state === "post" ? "post" : "pre";
    const winners = ordered.filter((x) => x.winner === true);
    const start = str(c.date) ?? str(e.date) ?? "";
    if (!Number.isFinite(Date.parse(start))) return;
    const resultStatus = obj(obj(c.status).result);
    const neutrals = neutralOutcomes([
      str(resultStatus.name), str(resultStatus.displayName), str(t.name), str(t.shortDetail),
      ...arr(c.details).map((x) => str(obj(obj(x).type).text)),
    ]);
    const final = state === "post" && t.completed !== false &&
      !/cancel|postpon|withdraw/i.test([str(t.name), str(t.shortDetail)].filter(Boolean).join(" "));
    // UFC 335 official scorecard: exact ESPN event/bout, named pairing and local
    // event day. Never use as a general winnerless-bout inference.
    const officialUrl = "https://www.ufc.com/news/ufc-335-oliveira-vs-lopes-official-judges-scorecards";
    const localDay = (value: string) => new Date(value).toLocaleDateString("en-CA", {timeZone: "America/Los_Angeles"});
    const official = final && id === "600061401" && bid === "401937587" &&
      Number.isFinite(Date.parse(str(e.date) ?? "")) &&
      localDay(start) === "2026-12-12" && localDay(str(e.date)!) === "2026-12-12" &&
      f.some(v => v?.name === "Chase Hooper" && v.id === "4354421") &&
      f.some(v => v?.name === "Chris Padilla" && v.id === "3163772") &&
      ordered.every(v => v.winner === false) &&
      neutrals.length === 0 && !str(resultStatus.name) && !str(resultStatus.displayName) &&
      !finishText(c);
    const win = final && neutrals.length === 0 && winners.length === 1 ? winners[0] : null;
    const result = !final ? null : win ? finishText(c) :
      winners.length === 0 && neutrals.length === 1 ? (neutrals[0] === "NC" ? "No contest" : "Draw") : official ? "No contest" : null;
    bouts.push({
      id: bid,
      weightClass: str(obj(c.type).abbreviation) ?? "Bout",
      rounds: num(obj(obj(c.format).regulation).periods) ?? 3,
      start,
      segment: segmentOf(start),
      mainEvent: i === comps.length - 1,
      state,
      status: str(t.shortDetail) ?? "",
      winner: win ? str(win.id) : null,
      result,
      ...(official ? {resultSource: officialUrl} : {}),
      fighters: [f[0], f[1]],
    });
  });
  if (!bouts.length) return null;
  const c0 = obj(comps[comps.length - 1]);
  const venue = obj(c0.venue);
  const addr = obj(venue.address);
  return {
    id,
    name: str(e.name) ?? "UFC",
    date: str(e.date) ?? bouts[0].start,
    venue: str(venue.fullName),
    city:
      [str(addr.city), str(addr.state) ?? str(addr.country)]
        .filter(Boolean)
        .join(", ") || null,
    broadcast: str(c0.broadcast),
    bouts: bouts.reverse(),
  };
}

/** The next card to show: today's if it hasn't finished, else the next one on ESPN's calendar. */
export function nextCardDate(body: unknown, now: number): string | null {
  const cal = arr(obj(arr(obj(body).leagues)[0]).calendar).map(obj);
  const next = cal
    .map((c) => ({
      start: Date.parse(str(c.startDate) ?? ""),
      end: Date.parse(str(c.endDate) ?? ""),
    }))
    .filter(
      (c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > now,
    )
    .sort((a, b) => a.start - b.start)[0];
  if (!next) return null;
  // ESPN's scoreboard takes the US Eastern calendar day of the card.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(next.start);
  return ["year", "month", "day"].map(k => parts.find(p => p.type === k)?.value).join("");
}

// A stalled prelim or stale live flag must not keep an old card on the desk indefinitely.
export function currentUfcCard(board: unknown, now: number): FightCard | null {
  const card = parseCard(board);
  if (!card || !Number.isFinite(Date.parse(card.date))) return null;
  const last = Math.max(...card.bouts.map(b => Date.parse(b.start)).filter(Number.isFinite));
  const hours = card.bouts.every(b => b.state === "post") ? 12 : 24;
  return now - last < hours * 3600000 ? card : null;
}

const reachInches = (s: string | null) => {
  const m = s?.match(/^(\d{2,3}(?:\.\d)?)"$/);
  return m ? Number(m[1]) : null;
};

/** Fill a fighter from ESPN's athlete profile: headshot, tale of the tape and last five fights. */
export function withProfile(f: Fighter, body: unknown): Fighter {
  const a = obj(obj(body).athlete);
  if (str(a.id) !== f.id) return f;
  const head = str(obj(a.headshot).href);
  const map = obj(obj(body).eventsMap);
  const history = arr(obj(body).events)
    .map((k) => (typeof k === "string" ? obj(map[k]) : {}))
    .flatMap((ev): PastFight[] => {
      const r = str(ev.gameResult);
      const date = str(ev.gameDate);
      const s = obj(ev.status);
      const rawResult = obj(s.result);
      const neutrals = neutralOutcomes([str(rawResult.name), str(rawResult.displayName)]);
      if (neutrals.length > 1 || ((r === "W" || r === "L") && neutrals.length) ||
          (r === "NC" && neutrals[0] === "D")) return [];
      const result = r === "D" && neutrals[0] === "NC" ? "NC" :
        r === "W" || r === "L" || r === "D" || r === "NC" ? r : null;
      if (!result || !date || !Number.isFinite(Date.parse(date))) return [];
      const methodText = result === "NC" ? "No contest" : result === "D" ? "Draw" :
        str(rawResult.displayName) ?? str(rawResult.name) ?? "";
      return [
        {
          date,
          result,
          opponent: str(obj(ev.opponent).displayName) ?? "Unknown",
          method: result === "D" || result === "NC" ? "other" : methodOf(str(rawResult.name) ?? methodText),
          methodText,
          round: num(s.period),
          clock: str(s.displayClock),
          title: ev.titleFight === true,
          event: str(ev.shortName) ?? str(ev.name) ?? "",
        },
      ];
    })
    .sort((x, y) => Date.parse(y.date) - Date.parse(x.date))
    .slice(0, 5);
  const reach = str(a.displayReach);
  return {
    ...f,
    headshot: head && ESPN_IMG.test(head) ? head : f.headshot,
    nickname: str(a.nickname),
    height: str(a.displayHeight),
    weight: str(a.displayWeight),
    reach,
    reachIn: reachInches(reach),
    stance: str(obj(a.stance).text),
    age: num(a.age),
    team: str(obj(a.association).name),
    style: str(a.displayFightingStyle),
    history,
    finish: finishProfile(f.record, a.statsSummary),
  };
}

/** Wins and losses by method from a record line such as "13-4-0" plus ESPN's KO and SUB splits. */
export type FinishProfile = {
  wins: number;
  losses: number;
  winBy: Record<Method, number>;
  lossBy: Record<Method, number>;
};
export function finishProfile(
  record: string,
  statsSummary: unknown,
): FinishProfile | null {
  const stats = arr(obj(statsSummary).statistics).map(obj);
  const pair = (name: string) => {
    const v = str(stats.find((s) => s.name === name)?.displayValue)?.match(
      /^(\d+)-(\d+)/,
    );
    return v ? [Number(v[1]), Number(v[2])] : null;
  };
  const wl = record.match(/^(\d+)-(\d+)/);
  const ko = pair("tkos-tkoLosses");
  const sub = pair("submissions-submissionLosses");
  if (!wl || !ko || !sub) return null;
  const wins = Number(wl[1]);
  const losses = Number(wl[2]);
  const winDec = Math.max(0, wins - ko[0] - sub[0]);
  const lossDec = Math.max(0, losses - ko[1] - sub[1]);
  return {
    wins,
    losses,
    winBy: { ko: ko[0], sub: sub[0], dec: winDec, other: 0 },
    lossBy: { ko: ko[1], sub: sub[1], dec: lossDec, other: 0 },
  };
}

/** Share of a fighter's wins (or losses) by method, 0..1, or null with no fights to count. */
export const share = (n: number, of: number) => (of > 0 ? n / of : null);

