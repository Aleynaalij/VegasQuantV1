/**
 * In-game lines for the live board, every minute by cron with the feed token. For each sport, ESPN's
 * scoreboard says whether any game is in progress; only then is PropLine asked for that sport's
 * live spread, total and moneyline (one request per live sport), so quiet minutes cost no credits.
 * LIVE_LINE_SPORTS (comma list) limits the sports; it defaults to all six (UFC included: one
 * request a minute while a bout is in the cage). After PropLine refuses a request (HTTP 429) every
 * PropLine caller pauses (propline-gate.ts), so a refusing account is not asked every minute.
 * Requests are counted by UTC day; once the daily allowance is known (PROPLINE_DAILY_LIMIT, or
 * learned from a day that ran out), the board reads every few minutes instead of every minute so
 * the allowance lasts until the midnight UTC reset.
 */
import { createClient } from "@supabase/supabase-js";
import {
  BOOKS,
  ESPN_PATHS,
  espnLive,
  liveSnapshots,
  marketsFor,
  PROPLINE_KEYS,
  readPropLine,
  ufcLive,
  type BoardSport,
} from "./propline-live.ts";
import {
  type Budget,
  dailyLimit,
  liveInterval,
  noteRequests,
  propLineGate,
  PropLineLimited,
  readingMinute,
  recordRecovery,
  recordRefusal,
} from "./propline-gate.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

async function rpc(name: string, args?: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
/** Yesterday's and today's US Eastern dates: a game past midnight is filed under its start day. */
const days = (now: number) =>
  [now - 86400000, now].map((t) =>
    new Date(t)
      .toLocaleDateString("en-CA", { timeZone: "America/New_York" })
      .replaceAll("-", ""),
  );

type EspnSport = Exclude<BoardSport, "boxing">;

async function espnGames(sport: EspnSport, now: number) {
  const boards = await Promise.all(
    days(now).map(async (d) => {
      const r = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/${ESPN_PATHS[sport]}/scoreboard?dates=${d}&limit=500${sport === "ncaab" ? "&groups=50" : ""}`,
        {
          headers: {
            "User-Agent": "VegasQuant/1.0 (sports research; vegasquant.app)",
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!r.ok) throw Error(`ESPN ${r.status}`);
      const body = await r.json();
      return sport === "ufc" ? ufcLive(body) : espnLive(body);
    }),
  );
  const seen = new Set<string>();
  return boards.flat().filter((g) => !seen.has(g.id) && seen.add(g.id));
}

// Boxing has no ESPN feed; boxing-sync collects its live lines.
const ALL: EspnSport[] = ["nfl", "nba", "nhl", "ncaab", "soccer", "ufc"];

Deno.serve(async (req: Request) => {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  const key = Deno.env.get("PROPLINE_API_KEY") ?? "";
  const wanted = (Deno.env.get("LIVE_LINE_SPORTS") ?? "")
    .split(",")
    .map((s) => s.trim());
  const sports = ALL.filter((s) => !wanted.some(Boolean) || wanted.includes(s));
  const books = [...new Set(Object.keys(BOOKS))].join(",");
  const report: Record<string, unknown> = {};
  let requests = 0;
  // PropLine refused recently: ask nothing until the pause ends (ESPN is free but unneeded).
  const gate = await propLineGate(db, Date.now());
  if (gate.until !== null)
    return Response.json({
      requests,
      paused_until: new Date(gate.until).toISOString(),
    });
  let pending = gate.pending;
  // Which sports have games in progress (ESPN, free), before any PropLine request.
  const live: { sport: EspnSport; games: Awaited<ReturnType<typeof espnGames>> }[] = [];
  for (const sport of sports) {
    try {
      const games = await espnGames(sport, Date.now());
      if (games.length) live.push({ sport, games });
      else report[sport] = "no live games";
    } catch (e) {
      const m = (e instanceof Error ? e.message : "failed").slice(0, 120);
      console.error(`live-sync ${sport}: ${m}`);
      report[sport] = { error: m };
    }
  }
  if (!live.length) return Response.json({ requests, report });
  // Spread what is left of today's allowance over the minutes until the reset.
  const budget: Budget | null = await db.rpc("propline_budget").then(
    (r) => (r.error ? null : (r.data as Budget)),
    () => null,
  );
  const limit = dailyLimit(Deno.env.get("PROPLINE_DAILY_LIMIT"), budget);
  const now = Date.now();
  const every = liveInterval(limit, budget?.requests ?? 0, live.length, now);
  if (every !== null) report.pacing = { limit, today: budget?.requests ?? 0, every_minutes: every };
  if (!readingMinute(every, now)) return Response.json({ requests, report });
  for (const { sport, games } of live) {
    try {
      requests++;
      let data: unknown;
      let refused = false;
      try {
        data = await readPropLine(
          `sports/${PROPLINE_KEYS[sport]}/odds?markets=${marketsFor(sport).join(",")}&bookmakers=${books}`,
          key,
        );
      } catch (e) {
        refused = e instanceof PropLineLimited;
        throw e;
      } finally {
        // Counted whether it succeeded or not: an attempt spends the allowance.
        if (key.trim()) await noteRequests(db, 1, refused);
      }
      if (pending) {
        // PropLine answered after a refusal: the next refusal starts a fresh, short pause.
        pending = false;
        // A failed write only means the next refusal pauses longer; the quotes still save.
        await recordRecovery(db, "live-sync").catch(() => {});
      }
      const snapshots = liveSnapshots(data, games, Date.now(), sport);
      const saved = snapshots.length
        ? await rpc("ingest_live_quotes", { p: { sport, snapshots } })
        : null;
      report[sport] = {
        live: games.length,
        matched: new Set(snapshots.map((s) => s.game_id)).size,
        books: [...new Set(snapshots.map((s) => s.book))].sort(),
        suspended: snapshots.filter((s) => s.suspended).length,
        saved,
      };
    } catch (e) {
      if (e instanceof PropLineLimited) {
        // One refusal pauses every PropLine caller; the remaining sports wait too.
        const p = await recordRefusal(db, "live-sync", e.retryAfter, Date.now());
        report[sport] = { error: e.message };
        report.paused_until = new Date(p.until).toISOString();
        break;
      }
      // PropLine and ESPN errors carry no upstream body; database errors are short.
      const m = (e instanceof Error ? e.message : "failed").slice(0, 120);
      console.error(`live-sync ${sport}: ${m}`);
      report[sport] = { error: m };
    }
  }
  return Response.json({ requests, report });
});
