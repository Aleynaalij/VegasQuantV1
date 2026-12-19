// Walk-forward validation of the competition forecast, league by league (Mike, Dec 19).
//
// Usage: npx tsx scripts/research/competition-backtest.ts [YYYY-MM-DD] [cacheDir]
// Fetches every day's ESPN scoreboard (ranges are not served) for three years before the
// evaluation window plus the window itself, then scores every league match in the last 12 months
// with exactly the input production uses: regulation scores only, no shots, cards or lineups.
// Each market is compared with the league's own base rate over the prior 365 days (paired log
// loss). Paste the printed table into src/lib/competition-validation.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { forecast } from "./epl-preview";
import type { ModelMatch } from "../../supabase/functions/soccer-paper/model";
import { MARKETS, type Market } from "../../src/lib/competition-validation";

const DAY = 86400000;
const LEAGUES = [
  "eng.1",
  "esp.1",
  "fra.1",
  "ita.1",
  "ger.1",
  "por.1",
  "ned.1",
  "tur.1",
  "ksa.1",
  "sco.1",
  "bra.1",
];
const asOf = Date.parse(
  process.argv[2] ?? new Date().toISOString().slice(0, 10),
);
const cache = process.argv[3];
const evalFrom = asOf - 365 * DAY;

async function get(url: string) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((s) => setTimeout(s, 1000 * (i + 1)));
  }
  throw Error("Unavailable: " + url);
}

type Stat = { name: string; displayValue: string };
const stat = (t: { statistics?: Stat[] }, name: string) => {
  const v = t.statistics?.find((x) => x.name === name)?.displayValue;
  return v == null || v === "" || !Number.isFinite(+v) ? null : +v;
};
async function history(league: string): Promise<ModelMatch[]> {
  const file = cache && `${cache}/${league}.json`;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const days: string[] = [];
  for (let t = evalFrom - 3 * 365 * DAY; t < asOf; t += DAY)
    days.push(new Date(t).toISOString().slice(0, 10).replaceAll("-", ""));
  const rows = new Map<string, ModelMatch>();
  for (let i = 0; i < days.length; i += 12)
    await Promise.all(
      days.slice(i, i + 12).map(async (d) => {
        const data = await get(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${d}&limit=1000`,
        );
        for (const e of data.events ?? []) {
          const c = e.competitions?.[0];
          if (
            !c?.status?.type?.completed ||
            c.status.type.name !== "STATUS_FULL_TIME" ||
            c.neutralSite
          )
            continue;
          const side = (s: string) =>
            c.competitors.find((x: { homeAway: string }) => x.homeAway === s);
          const h = side("home"),
            a = side("away");
          if (!h || !a) continue;
          rows.set(e.id, {
            kickoff: Date.parse(c.date || e.date),
            home: h.team.id,
            away: a.team.id,
            hg: +h.score,
            ag: +a.score,
            // The same input as production: the Premier League model also reads shots and red
            // cards; every other league has scores only.
            ...(league === "eng.1"
              ? {
                  hs: stat(h, "totalShots"),
                  as: stat(a, "totalShots"),
                  hst: stat(h, "shotsOnTarget"),
                  ast: stat(a, "shotsOnTarget"),
                  red: (c.details ?? []).some(
                    (x: { redCard?: boolean }) => x.redCard === true,
                  ),
                }
              : { hs: null, as: null, hst: null, ast: null, red: false }),
            homeXI: [],
            awayXI: [],
          });
        }
      }),
    );
  const out = [...rows.values()].sort((x, y) => x.kickoff - y.kickoff);
  if (file) {
    mkdirSync(cache!, { recursive: true });
    writeFileSync(file, JSON.stringify(out));
  }
  return out;
}

const loss = (p: number, hit: boolean) =>
  -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, hit ? p : 1 - p)));
const outcome = (m: ModelMatch) => (m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2);
const events: Record<
  Exclude<Market, "x12">,
  [keyof NonNullable<ReturnType<typeof forecast>>, (m: ModelMatch) => boolean]
> = {
  over25: ["over", (m) => m.hg + m.ag >= 3],
  over15: ["over15", (m) => m.hg + m.ag >= 2],
  btts: ["btts", (m) => m.hg > 0 && m.ag > 0],
};

export function validate(all: ModelMatch[], from: number, to: number) {
  const diffs = Object.fromEntries(
    MARKETS.map((k) => [k, [] as [number, number][]]),
  ) as Record<Market, [number, number][]>;
  for (const m of all.filter((x) => x.kickoff >= from && x.kickoff < to)) {
    const f = forecast(all, m.home, m.away, m.kickoff);
    if (!f) continue;
    const day = Math.floor(m.kickoff / DAY) * DAY;
    const prior = all.filter(
      (x) => x.kickoff < day && day - x.kickoff <= 365 * DAY,
    );
    const rate = (hit: (x: ModelMatch) => boolean) =>
      (prior.filter(hit).length + 1) / (prior.length + 2);
    const y = outcome(m);
    diffs.x12.push([
      -Math.log(f.p[y]),
      -Math.log(rate((x) => outcome(x) === y)),
    ]);
    for (const [k, [field, hit]] of Object.entries(events) as [
      Exclude<Market, "x12">,
      (typeof events)["btts"],
    ][])
      diffs[k].push([
        loss(f[field] as number, hit(m)),
        loss(rate(hit), hit(m)),
      ]);
  }
  const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    n: diffs.x12.length,
    markets: Object.fromEntries(
      MARKETS.map((k) => {
        const d = diffs[k],
          n = d.length || 1;
        const gain = d.map(([a, b]) => b - a),
          mean = gain.reduce((s, x) => s + x, 0) / n;
        const sd = Math.sqrt(
          gain.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, n - 1),
        );
        return [
          k,
          {
            model: r4(d.reduce((s, x) => s + x[0], 0) / n),
            base: r4(d.reduce((s, x) => s + x[1], 0) / n),
            z: sd ? Math.round((mean / (sd / Math.sqrt(n))) * 100) / 100 : 0,
          },
        ];
      }),
    ) as Record<Market, { model: number; base: number; z: number }>,
  };
}

async function main() {
  const out: Record<string, unknown> = {};
  for (const l of LEAGUES) {
    out[l] = validate(await history(l), evalFrom, asOf);
    console.error(l, JSON.stringify(out[l]));
  }
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  console.log(
    JSON.stringify(
      {
        checked: iso(asOf),
        from: iso(evalFrom),
        to: iso(asOf - DAY),
        leagues: out,
      },
      null,
      2,
    ),
  );
}
if (process.argv[1]?.endsWith("competition-backtest.ts")) void main();
