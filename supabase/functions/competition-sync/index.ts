import {
  propCreditsToday,
  prunePropCache,
  reservedToday,
  soccerPropsDue,
  soccerPropRequest,
  spendPropCredits,
} from "../sports-sync/cadence.ts";
import { COMPETITION_CAP, competitionLinesDue, linesCache } from "./cadence.ts";
import { identity, snapshots } from "./markets.ts";
import { competitionQuoteAudit, competitionAuditEnabled } from "./quote-audit.ts";
import { createClient } from "@supabase/supabase-js";
import {
  BOOKMAKERS,
  sha256,
  scoreboardGames,
} from "../sports-sync/normalize.ts";
import { read } from "../sports-sync/source.ts";

import { keys, type League } from "./registry.ts";
import { appearances } from "../soccer-paper/appearances.ts";
import { boxStats } from "./stats.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
async function rpc(name: string, args: Record<string, unknown>) {
  const { error, data } = await db.rpc(name, args);
  if (error) throw Error(name + " " + error.code);
  return data;
}
const leagues = Object.keys(keys) as League[];
async function schedule(l: League, a: string) {
  const dates = a.replaceAll("-", "");
  const { data, source } = await read(
    "https://site.api.espn.com/apis/site/v2/sports/soccer/" +
      l +
      "/scoreboard?dates=" +
      dates +
      "&limit=1000",
  );
  if (
    data?.leagues?.length !== 1 ||
    data.leagues[0].slug !== l ||
    !Array.isArray(data.events)
  )
    throw Error("Unconfirmed league");
  const games = scoreboardGames(data, "soccer", source);
  if (
    games.length !== data.events.length ||
    new Set(games.map((g) => g.provider_id)).size !== games.length ||
    games.some(
      (g) =>
        Date.parse(g.start_time) < Date.parse(a) - 86400000 ||
        Date.parse(g.start_time) >= Date.parse(a) + 172800000,
    )
  )
    throw Error("Incomplete range");
  // Completed matches carry team shots and red cards for the goals model (null counts are gaps).
  const events = new Map(
    (data.events as { id?: unknown }[]).map((e) => [String(e?.id), e]),
  );
  return games.map((g) => ({
    ...g,
    id: l + ":" + g.provider_id,
    ...(g.completed ? { stats: boxStats(events.get(g.provider_id)) } : {}),
  }));
}
type OddsEvent = { id: string; sport_key: string; commence_time: string; home_team: string; away_team: string };
/** The Odds API's event list for a league: free (no credits), upcoming within a week. */
async function listedEvents(l: League, key: string) {
  const { data } = await read(
    "https://api.the-odds-api.com/v4/sports/" + keys[l] + "/events?apiKey=" + encodeURIComponent(key),
  );
  if (!Array.isArray(data)) throw Error("events");
  const now = Date.now();
  return (data as OddsEvent[]).filter(
    (e) =>
      e?.sport_key === keys[l] &&
      Date.parse(e.commence_time) > now &&
      Date.parse(e.commence_time) < now + 7 * 86400000,
  );
}
async function coverage(l: League, key: string, listed?: OddsEvent[]) {
  const now = Date.now();
  const data = listed ?? (await listedEvents(l, key));
  const dates = [
    ...new Set<string>(
      data.map((e) =>
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: "America/New_York",
        }).format(Date.parse(e.commence_time)),
      ),
    ),
  ]
    .sort()
    .slice(0, 8);
  const games = (await Promise.all(dates.map((d) => schedule(l, d)))).flat();
  const pairs = data
    .map((e) => ({ e, g: identity(l, e, games, now) }))
    .filter((x) => x.g);
  const matched = pairs.filter(
    (x) =>
      pairs.filter((y) => y.g!.id === x.g!.id || y.e.id === x.e.id).length ===
      1,
  );
  return { matched, games, listed: data.length };
}
const SPORT = { p_sport: "competitions" };
/** Lines and props each take at most half the competitions' day, so neither starves the other. */
const HALF = COMPETITION_CAP / 2;
type Run = {
  settings: any;
  cache: Record<string, unknown>;
  linesAt: Record<string, string>;
  key: string;
  deadline: number;
  audit: { lines: number; props: number; omitted: number; enabled: boolean };
};
async function fetchAndWrite(
  l: League,
  kind: "lines" | "props",
  markets: string,
  key: string,
  targets: { e: OddsEvent; g: any }[],
  audit: Run["audit"],
) {
  const endpoint = "https://api.the-odds-api.com/v4/sports/" + keys[l];
  const path = kind === "lines" ? "" : "/events/" + targets[0].e.id;
  const r = await read(
    endpoint + path + "/odds?apiKey=" + encodeURIComponent(key) + "&bookmakers=" + BOOKMAKERS +
      "&markets=" + markets + "&oddsFormat=american",
  );
  if (r.remaining !== null)
    await rpc("sports_feed_checkpoint", { ...SPORT, p: { credits_remaining: r.remaining } });
  const events = kind === "lines" ? r.data : [r.data];
  if (!Array.isArray(events)) throw Error("Unexpected odds");
  let n = 0;
  for (const { e, g } of targets) {
    if (!g || Date.parse(g.start_time) <= Date.now()) continue;
    const found = events.filter((x: any) => x?.id === e.id);
    if (found.length > 1) continue;
    const prices = snapshots(l, g, found[0] ?? { ...e, bookmakers: [] }, r.source, markets.split(","), Date.now());
    await rpc("competition_prices_write", { l, fixture: g, external_id: e.id, kind, prices });
    n += prices.reduce((m, p) => m + p.outcomes.length, 0);
    // Existing scheduled request only; normalizer remains unchanged. Store no raw receipt or secrets.
    if (audit[kind] > 0) {
      audit[kind]--;
      try {
        console.info(JSON.stringify({ type: "competition_quote_audit_v1", league: l, event: g.provider_id,
          responseSha256: r.source.sha256, observedAt: r.source.retrieved_at,
          markets: competitionQuoteAudit(found[0] ?? null, prices, markets.split(",")) }));
      } catch { /* Diagnostics must never alter a successful quote write or force retries. */ }
    } else if (audit.enabled) audit.omitted++;
  }
  return n;
}
/** Mirror a successful reservation in the run's settings, so later leagues see today's true total
 *  (lines spent = reserved - props, so a prop reservation must count here too). */
function noteReserved(s: { credit_day?: string | null; daily_reserved?: number | null }, now: number, cost: number) {
  s.daily_reserved = reservedToday(s, now) + cost;
  s.credit_day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));
}
/** One league's due work: lines on its cadence, then props for every match due before kickoff. */
async function priceLeague(l: League, run: Run) {
  const { settings: s, cache, linesAt, key } = run;
  const now = Date.now();
  const listed = await listedEvents(l, key);
  const kickoffs = listed.map((e) => Date.parse(e.commence_time));
  const last = linesAt[l] ? Date.parse(linesAt[l]) : null;
  const linesDue = s.lines_enabled && competitionLinesDue(kickoffs, last, now);
  const propsMaybe =
    s.props_enabled &&
    listed.some((e) =>
      soccerPropsDue(Date.parse(e.commence_time), now, typeof cache[e.id] === "string" ? Date.parse(cache[e.id] as string) : null),
    );
  if (!linesDue && !propsMaybe) return { l, state: "not due" };
  const { matched } = await coverage(l, key, listed);
  if (!matched.length) return { l, state: "no exact fixtures" };
  const outcomes = { lines: 0, props: 0 };
  const requests: string[] = [];
  if (linesDue) {
    const spentLines = reservedToday(s, now) - propCreditsToday(cache, now);
    if (spentLines + 2 <= HALF && (await rpc("sports_reserve_credits", { ...SPORT, p_cost: 2 })) === true) {
      noteReserved(s, now, 2);
      linesAt[l] = new Date(now).toISOString();
      await rpc("sports_feed_checkpoint", { ...SPORT, p: { lines_fetched: linesAt } });
      requests.push("lines");
      outcomes.lines += await fetchAndWrite(l, "lines", "h2h,totals", key, matched, run.audit);
    }
  }
  if (s.props_enabled) {
    const due = matched
      .filter(({ e }) =>
        soccerPropsDue(Date.parse(e.commence_time), Date.now(), typeof cache[e.id] === "string" ? Date.parse(cache[e.id] as string) : null),
      )
      .sort((x, y) => Date.parse(x.e.commence_time) - Date.parse(y.e.commence_time));
    for (let i = 0; i < due.length && Date.now() < run.deadline; i++) {
      const spent = propCreditsToday(cache, Date.now());
      const { markets, cost } = soccerPropRequest(
        Deno.env.get("SOCCER_ASSISTS_ENABLED") === "true",
        HALF - spent,
        due.length - i,
      );
      if (spent + cost > HALF) break;
      if ((await rpc("sports_reserve_credits", { ...SPORT, p_cost: cost })) !== true) break;
      noteReserved(s, Date.now(), cost);
      spendPropCredits(cache, Date.now(), cost);
      cache[due[i].e.id] = new Date().toISOString();
      await rpc("sports_feed_checkpoint", { ...SPORT, p: { prop_fetched: cache } });
      requests.push("props");
      outcomes.props += await fetchAndWrite(l, "props", markets, key, [due[i]], run.audit);
    }
  }
  return { l, requests, outcomes };
}
/** Every competition, every run: each league prices what is due, within the run's time limit. */
async function priceAll() {
  const key = Deno.env.get("ODDS_API_KEY");
  if (!key) return { state: "not configured" };
  if ((await rpc("sports_refresh_lease", SPORT)) !== true) return { state: "busy" };
  try {
    const settings = await rpc("sports_feed_settings", SPORT);
    if (!settings || (!settings.lines_enabled && !settings.props_enabled)) return { state: "paused" };
    const now = Date.now();
    const run: Run = {
      settings,
      cache: prunePropCache({ ...(settings.prop_fetched ?? {}) }, now),
      linesAt: linesCache(settings.lines_fetched, leagues, now),
      key,
      deadline: now + 75000,
      audit: competitionAuditEnabled(Deno.env.get("SOCCER_COMPETITION_QUOTE_AUDIT_UNTIL_UTC"), now)
        ? { lines: 8, props: 16, omitted: 0, enabled: true }
        : { lines: 0, props: 0, omitted: 0, enabled: false },
    };
    // Start from a rotating league so a slow run never leaves the same league last every time.
    const first = Math.floor(now / (15 * 60000)) % leagues.length;
    const order = leagues.map((_, i) => leagues[(first + i) % leagues.length]);
    const results: unknown[] = [];
    for (const l of order) {
      if (Date.now() >= run.deadline) {
        results.push({ l, state: "deferred" });
        continue;
      }
      try {
        results.push(await priceLeague(l, run));
      } catch (e) {
        results.push({ l, error: String(e instanceof Error ? e.message : e).slice(0, 80) });
      }
    }
    await rpc("sports_feed_checkpoint", { ...SPORT, p: { prop_fetched: run.cache, lines_fetched: run.linesAt } });
    if (run.audit.omitted) { try { console.info(JSON.stringify({ type: "competition_quote_audit_omitted_v1", count: run.audit.omitted })); } catch { /* optional diagnostics */ } }
    return { state: "ok", results };
  } finally {
    await rpc("sports_refresh_lease", { ...SPORT, p_release: true });
  }
}
// Player appearances for every domestic league from ESPN's final summaries (free; no odds credits).
// A summary that fails the parser's checks is saved without players and retried later.
async function playerHistory() {
  const todo: { league: League; event: string }[] = await rpc(
    "competition_form_missing",
    { per_league: 25 },
  );
  const batch: unknown[] = [];
  const failures: string[] = [];
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(
      todo.slice(i, i + 6).map(async ({ league, event }) => {
        try {
          // Through read(): ESPN answers Deno's default User-Agent with 403.
          const { data } = await read(
            `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${encodeURIComponent(event)}`,
          );
          const record = appearances(data, event, league);
          batch.push(record ? { league, ...record } : { league, event, players: null });
        } catch (e) {
          // Network trouble is not a failed check: no attempt is recorded, the next run retries.
          failures.push(league + " " + event + " " + String(e).slice(0, 40));
        }
      }),
    );
    if (failures.length >= 12) break;
  }
  const saved = batch.length ? await rpc("competition_form_save", { batch }) : 0;
  return {
    requested: todo.length,
    saved,
    unverified: batch.filter((b) => (b as { players: unknown }).players === null).length,
    failures: failures.slice(0, 10),
  };
}

Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (
    req.method !== "POST" ||
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response(null, { status: 401 });
  const { audit, price, form } = await req.json();
  if (form === true) return Response.json(await playerHistory());
  // Every competition on each run ("rotate" is the old cron body, kept as an alias).
  if (price === "all" || price === "rotate") return Response.json(await priceAll());
  if (leagues.includes(audit)) {
    const key = Deno.env.get("ODDS_API_KEY");
    if (!key) return Response.json({ error: "No key" });
    try {
      const { matched, games, listed } = await coverage(audit, key);
      return Response.json({
        listed,
        scheduled: games.length,
        matched: matched.map((x) => [x.g!.id, x.g!.start_time]),
      });
    } catch {
      return Response.json({
        error: "coverage unavailable",
      });
    }
  }
  const batch = await rpc("competition_batch", {});
  const ok: unknown[] = [],
    failures: string[] = [];
  for (let i = 0; i < batch.length; i += 2) {
    await Promise.all(
      batch
        .slice(i, i + 2)
        .map(async ({ league, day }: { league: League; day: string }) => {
          try {
            const games = (await schedule(league, day)).filter(
              (g) => g.completed,
            );
            ok.push({ league, day, games });
          } catch (e) {
            failures.push(league + " " + day + " " + String(e).slice(0, 50));
          }
        }),
    );
    if (failures.length >= 4) break;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  if (ok.length) await rpc("competition_days_save", { batch: ok });
  return Response.json({ saved: ok.length, failures });
});
