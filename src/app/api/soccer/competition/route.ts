import { unstable_cache } from "next/cache";
import { boundPrices } from "@/lib/competition-prices";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl, publishableKey } from "@/lib/supabase";
import { competitionResearchAccess } from "@/lib/competition-research-access";
import {
  soccerLeague,
  soccerEventId,
  parseSoccerMatch,
} from "@/lib/soccer-match";
import {
  easternDay,
  weekDays,
  type Competition,
} from "@/lib/soccer-competitions";
import { readDay } from "@/lib/soccer-scoreboard";
import { competitionReport, historyBlocks } from "@/lib/competition-research";

const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const request: typeof fetch = (url, init) =>
  fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5500),
  });
const day = unstable_cache(
  (league: Competition, date: string) => readDay(league, date, request),
  ["soccer-fixture-468"],
  { revalidate: 60 },
);
export async function GET(req: Request) {
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1") return reply(null, 403);
  const q = new URL(req.url).searchParams,
    league = soccerLeague(q.get("league") ?? ""),
    event = soccerEventId(q.get("event") ?? ""),
    date = q.get("date") ?? "";
  const now = Date.now();
  if (
    !league ||
    league === "eng.1" ||
    !event ||
    ![-1, 0, 1, 2, 3].some((w) => weekDays(now, w).includes(date))
  )
    return reply(null, 400);
  try {
    const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return reply(null, 401);
    const db = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const access = await competitionResearchAccess(
      token,
      () => db.auth.getUser(token),
      () => db.rpc("sports_home", { p_sport: "soccer", p_days: 10 }),
    );
    if (access !== 200) return reply(null, access);
    const g = (await day(league, date)).find(
      (x) =>
        x.provider_id === event &&
        easternDay.format(Date.parse(x.start_time)) === date,
    );
    if (!g) return reply(null, 404);
    const summary = async () => {
      const res = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${event}`,
        {
          next: { revalidate: 60 },
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) return null;
      const raw = await res.json(),
        c = raw.header?.competitions?.[0];
      if (
        (raw.header?.id ?? c?.id) !== event ||
        Date.parse(c?.date) !== Date.parse(g.start_time) ||
        !(["home", "away"] as const).every((s) =>
          c.competitors.some(
            (t: { homeAway: string; team?: { id: string } }) =>
              t.homeAway === s && t.team?.id === g[s].provider_id,
          ),
        )
      )
        return null;
      return parseSoccerMatch(raw, league, event, new Date().toISOString());
    };
    const [history, match, prices] = await Promise.all([
      Promise.allSettled(
        historyBlocks(Date.parse(easternDay.format(now))).map(
          async ([a, b]) => {
            const { data, error } = await db.rpc(
              "competition_history_read",
              { l: league, a, b },
            );
            if (error || !Array.isArray(data?.games))
              throw Error("Missing history");
            return {
              games: data.games as import("@/lib/sport-contract").SportGame[],
              complete: data.complete === true,
            };
          },
        ),
      ),
      summary().catch(() => null),
      db.rpc("competition_prices", { l: league, ev: event }).then(
        ({ data }) => data,
        () => null,
      ),
    ]);
    const rows = history.flatMap((r) =>
      r.status === "fulfilled" ? r.value.games : [],
    );
    const report = competitionReport(
      league,
      g,
      rows,
      Date.now(),
      history.filter((r) => r.status === "rejected" || !r.value.complete)
        .length,
    );
    if (match && match.state !== "upcoming" && report.model) {
      return reply({
        report: { ...report, model: null, reason: "Pre-match forecast closed" },
        match,
      });
    }
    const result =
      report.model && prices
        ? boundPrices(league, g, [prices], Date.now())?.match.result
        : null;
    return reply({
      report,
      match,
      comparison: result
        ? { fair: result.fair, observedAt: result.observedAt }
        : null,
    });
  } catch {
    return reply(null, 503);
  }
}
