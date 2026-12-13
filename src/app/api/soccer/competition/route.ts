import { unstable_cache } from "next/cache";
import { requestUser } from "@/lib/billing-server";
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
import { readDay, readRange } from "@/lib/soccer-scoreboard";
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
const block = unstable_cache(
  async (league: Competition, start: string, end: string) => {
    const games = await readRange(league, start, end, request);
    // A late kickoff can cross midnight UTC. Allow a boundary day only and
    // deduplicate the overlap by competition/event before counting any result.
    const first = Date.parse(start) - 86400000,
      after = Date.parse(end) + 2 * 86400000;
    if (
      games.some(
        (g) =>
          Date.parse(g.start_time) < first || Date.parse(g.start_time) >= after,
      )
    )
      throw Error("Unexpected range");
    return games.filter((g) => g.completed);
  },
  ["soccer-history-468"],
  { revalidate: 86400 },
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
    const viewer = await requestUser(req);
    if (!viewer) return reply(null, 401);
    const { data, error } = await viewer.db.rpc("sports_home", {
      p_sport: "soccer",
      p_days: 10,
    });
    if (
      error ||
      data?.access !== true ||
      data.sport !== "soccer" ||
      data.version !== 1
    )
      return reply(null, 403);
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
    const [history, match] = await Promise.all([
      Promise.allSettled(
        historyBlocks(now).map(([from, to]) => block(league, from, to)),
      ),
      summary().catch(() => null),
    ]);
    const rows = history.flatMap((r) =>
      r.status === "fulfilled" ? r.value : [],
    );
    const report = competitionReport(
      league,
      g,
      rows,
      Date.now(),
      history.filter((r) => r.status === "rejected").length,
    );
    if (match && match.state !== "upcoming" && report.model) {
      return reply({
        report: { ...report, model: null, reason: "Pre-match forecast closed" },
        match,
      });
    }
    return reply({ report, match });
  } catch {
    return reply(null, 503);
  }
}
