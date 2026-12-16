import {
  linesAllowed,
  propCreditsToday,
  reservedToday,
  soccerPropsDue,
  soccerPropRequest,
  PROP_CAP,
  spendPropCredits,
} from "../sports-sync/cadence.ts";
import { identity, snapshots } from "./markets.ts";
import { createClient } from "@supabase/supabase-js";
import {
  BOOKMAKERS,
  sha256,
  scoreboardGames,
} from "../sports-sync/normalize.ts";
import { read } from "../sports-sync/source.ts";

import { keys, type League } from "./registry.ts";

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
  return games.map((g) => ({ ...g, id: l + ":" + g.provider_id }));
}
async function coverage(l: League, key: string) {
  const url =
    "https://api.the-odds-api.com/v4/sports/" +
    keys[l] +
    "/events?apiKey=" +
    encodeURIComponent(key);
  const now = Date.now();
  const { data } = await read(url);
  if (!Array.isArray(data)) throw Error("events");
  const dates = [
    ...new Set<string>(
      data
        .filter(
          (e) =>
            e?.sport_key === keys[l] &&
            Date.parse(e.commence_time) > now &&
            Date.parse(e.commence_time) < now + 7 * 86400000,
        )
        .map((e) =>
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
// Share the existing sport lease, reserve floor, actual daily ledger and independent caps with EPL.
async function pricing(l: League) {
  const key = Deno.env.get("ODDS_API_KEY");
  if (!key) return { state: "not configured" };
  const { matched } = await coverage(l, key);
  if (!matched.length) return { state: "no exact fixtures" };
  const sport = { p_sport: "soccer" };
  if ((await rpc("sports_refresh_lease", sport)) !== true)
    return { state: "busy" };
  try {
    const s = await rpc("sports_feed_settings", sport);
    const now = Date.now();
    const cache = { ...s.prop_fetched };
    const spent = propCreditsToday(cache, now);
    const outcomes = { lines: 0, props: 0 };
    const requests: string[] = [];
    const due = matched
      .filter(({ e }) =>
        soccerPropsDue(
          Date.parse(e.commence_time),
          now,
          cache[e.id] ? Date.parse(cache[e.id]) : null,
        ),
      )
      .sort(
        (x, y) => Date.parse(x.e.commence_time) - Date.parse(y.e.commence_time),
      );
    const endpoint = "https://api.the-odds-api.com/v4/sports/" + keys[l];
    for (const kind of ["lines", "props"] as const) {
      const lines = kind === "lines";
      if (
        lines
          ? !s.lines_enabled ||
            !linesAllowed(
              "soccer",
              Math.max(0, reservedToday(s, now) - spent),
              2,
            )
          : !s.props_enabled ||
            !(s.max_prop_events > 0) ||
            !due.length ||
            spent + 2 > PROP_CAP.soccer
      )
        continue;
      const markets = lines
        ? "h2h,totals"
        : soccerPropRequest(
            Deno.env.get("SOCCER_ASSISTS_ENABLED") === "true",
            PROP_CAP.soccer - spent,
            due.length,
          ).markets;
      const cost = markets.split(",").length;
      if (
        (await rpc("sports_reserve_credits", { ...sport, p_cost: cost })) !==
        true
      )
        break;
      if (!lines) {
        spendPropCredits(cache, now, cost);
        cache[due[0].e.id] = new Date(now).toISOString();
        await rpc("sports_feed_checkpoint", {
          ...sport,
          p: { prop_fetched: cache },
        });
      }
      requests.push(kind);
      const path = lines ? "" : "/events/" + due[0].e.id;
      const r = await read(
        endpoint +
          path +
          "/odds?apiKey=" +
          encodeURIComponent(key) +
          "&bookmakers=" +
          BOOKMAKERS +
          "&markets=" +
          markets +
          "&oddsFormat=american",
      );
      if (r.remaining !== null)
        await rpc("sports_feed_checkpoint", {
          ...sport,
          p: { credits_remaining: r.remaining },
        });
      const events = lines ? r.data : [r.data];
      if (!Array.isArray(events)) throw Error("Unexpected odds");
      for (const { e, g } of lines ? matched : due.slice(0, 1)) {
        if (!g || Date.parse(g.start_time) <= Date.now()) continue;
        const found = events.filter((x) => x?.id === e.id);
        if (found.length > 1) continue;
        const prices = snapshots(
          l,
          g,
          found[0] ?? { ...e, bookmakers: [] },
          r.source,
          markets.split(","),
          Date.now(),
        );
        await rpc("competition_prices_write", {
          l,
          fixture: g,
          external_id: e.id,
          kind,
          prices,
        });
        outcomes[kind] += prices.reduce((n, p) => n + p.outcomes.length, 0);
      }
    }
    return { l, requests, outcomes };
  } finally {
    await rpc("sports_refresh_lease", { ...sport, p_release: true });
  }
}
Deno.serve(async (req) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (
    req.method !== "POST" ||
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response(null, { status: 401 });
  const { audit, price } = await req.json();
  // Rotate through all competitions without spending on empty schedules.
  if (price === "rotate") {
    const slot = Math.floor(Date.now() / (4 * 3600000));
    const settings = await rpc("sports_feed_settings", { p_sport: "soccer" });
    if (
      reservedToday(settings, Date.now()) >= 40 ||
      (!settings.lines_enabled && !settings.props_enabled)
    )
      return Response.json({ state: "paused" });
    for (let i = 0; i < 3; i++) {
      const result = await pricing(leagues[(slot * 3 + i) % leagues.length]);
      if (result.state !== "no exact fixtures") return Response.json(result);
    }
    return Response.json({ state: "no exact fixtures" });
  }
  if (leagues.includes(price)) return Response.json(await pricing(price));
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
