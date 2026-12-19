import { read } from "./source.ts";
import { storeEventProps } from "./event-props.ts";
import { createClient } from "@supabase/supabase-js";
import { contextBatch } from "./context-schedule.ts";
import {
  COST,
  DAILY_CAP,
  IDLE_INTERVAL,
  LINES_CAP,
  MARKETS,
  PROP_CAP,
  soccerPropRequest,
  nhlPropsDue,
  closingFirst,
  triedKey,
  nhlPropRequest,
  nhlPullAffordable,
  SCHEDULE_DAYS,
  etDayEnd,
  linesInterval,
  pricedForPacing,
  propCreditsToday,
  prunePropCache,
  reservedToday,
  linesAllowed,
  soccerPropsDue,
  spendPropCredits,
} from "./cadence.ts";
import {
  dates,
  gameForEvent,
  normalizeMarkets,
  bookSnapshots,
  BOOKMAKERS,
  oddsKeys,
  paths,
  scoreboardGames,
  soccerContributions,
  scoreboardUrl,
  sha256,
  summaryUrl,
} from "./normalize.ts";
import type {
  FeedSport as NewSport,
  SportGame,
} from "../../../src/lib/sport-contract.ts";
import { propLineSnapshots, readPropLine, upcomingEpl } from "./propline.ts";
import {
  noteRequests,
  propLineGate,
  PropLineLimited,
  recordRecovery,
  recordRefusal,
} from "../live-sync/propline-gate.ts";
const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
/** Supabase errors are plain objects: log their message, never "[object Object]". */
const msg = (e: unknown) =>
  e instanceof Error
    ? String(e)
    : e && typeof e === "object" && "message" in e
      ? `Error: ${String((e as { message: unknown }).message)}`
      : typeof e === "object"
        ? JSON.stringify(e)
        : String(e);
async function rpc(name: string, args: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
/**
 * Other books' quotes for "Best price", from the same response FanDuel's came from (no extra
 * credits). Stored apart from FanDuel's markets; a failure here is logged and never blocks FanDuel.
 */
async function books(
  sport: NewSport,
  data: unknown,
  games: SportGame[],
  source: Parameters<typeof bookSnapshots>[3],
  requested: string,
  errors: string[],
) {
  try {
    const snapshots = bookSnapshots(
      data,
      sport,
      games,
      source,
      Date.now(),
      requested.split(","),
    );
    if (snapshots.length)
      await rpc("ingest_sports_books", { p: { sport, snapshots } });
  } catch (e) {
    errors.push("books: " + msg(e).slice(0, 100));
  }
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST")
    return new Response("Method not allowed", { status: 405 });
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  const result: Record<string, unknown> = {};
  for (const sport of ["nhl", "ncaab", "soccer"] as NewSport[]) {
    const errors: string[] = [];
    const now = Date.now();
    let inserted = 0,
      settings: any;
    if ((await rpc("sports_refresh_lease", { p_sport: sport })) !== true) {
      result[sport] = { status: "IN_PROGRESS" };
      continue;
    }
    try {
      settings = await rpc("sports_feed_settings", { p_sport: sport });
      if (!settings) throw Error("Sport settings missing");
      const scheduleDue =
        !settings.last_schedule_at ||
        now - Date.parse(settings.last_schedule_at) >= 15 * 60000;
      if (scheduleDue) {
        const ds = dates(now, 1, SCHEDULE_DAYS[sport] ?? 7);
        for (let i = 0; i < ds.length; i += 3) {
          const batches = await Promise.allSettled(
            ds.slice(i, i + 3).map(async (day) => {
              const r = await read(scoreboardUrl(sport, day));
              const games = scoreboardGames(r.data, sport, r.source);
              if (sport === "soccer" && Deno.env.get("SOCCER_CONTRIBUTIONS_ENABLED") === "true") {
                await Promise.all(games.map(async (game) => {
                  if (!(game.completed || /IN_PROGRESS|HALFTIME|END_PERIOD|LIVE|FIRST_HALF|SECOND_HALF|FULL_TIME|FINAL/.test(game.status))
                    || !game.home_score && !game.away_score) return;
                  try {
                    const summary = await read(summaryUrl("soccer", game.provider_id));
                    const stats = soccerContributions(summary.data, game, summary.source);
                    if (!stats) return;
                    // Archive the supporting body separately. The game carries metadata only.
                    await rpc("ingest_sports", { p: { sport, source: summary.source,
                      details: { soccer_contributions: game.provider_id } } });
                    game.contributions = stats;
                  } catch (error) {
                    const reason = error instanceof Error && /^Summary HTTP [0-9]{3}$/.test(error.message)
                      ? error.message : "summary or storage unavailable";
                    console.warn("Soccer contributions unavailable", game.provider_id, reason);
                  }
                }));
              }
              await rpc("ingest_sports", {
                p: {
                  sport,
                  source: r.source,
                  games,
                  details: { day, games: games.length },
                },
              });
              return games.length;
            }),
          );
          for (const b of batches) {
            if (b.status === "fulfilled") inserted += b.value;
            else errors.push("schedule: " + msg(b.reason).slice(0, 100));
          }
        }
        if (!errors.length)
          await rpc("sports_feed_checkpoint", {
            p_sport: sport,
            p: { last_schedule_at: new Date(now).toISOString() },
          });
      }
      const rows = await db
        .from("sports_games")
        .select("id,payload")
        .eq("sport", sport)
        .gt("start_time", new Date(now).toISOString())
        .lt("start_time", new Date(now + 7 * 86400000).toISOString())
        .order("start_time");
      if (rows.error) throw rows.error;
      const games: SportGame[] = (rows.data || []).map((g: any) => ({
        ...g.payload,
        id: g.id,
      }));
      // One bulk read per successful schedule refresh, independent of The Odds API.
      if (sport === "soccer" && scheduleDue && !errors.length && settings.props_enabled &&
          Deno.env.get("PROPLINE_EPL_ENABLED") === "true" && games.some(g => upcomingEpl(g, now))) {
        const key = Deno.env.get("PROPLINE_API_KEY") ?? "";
        let asked = false;
        let refused = false;
        try {
          // PropLine refused recently: every caller waits out the same pause.
          const gate = await propLineGate(db, Date.now());
          if (gate.until !== null) throw Error("PropLine paused");
          asked = true;
          const data = await readPropLine(key);
          if (gate.pending) await recordRecovery(db, "sports-sync").catch(() => {});
          const snapshots = propLineSnapshots(data, games, Date.now());
          if (snapshots.length) await rpc("ingest_sports_books", { p: { sport, snapshots } });
        } catch (e) {
          if (e instanceof PropLineLimited) {
            refused = true;
            await recordRefusal(db, "sports-sync", e.retryAfter, Date.now()).catch(() => null);
          }
          const http = e instanceof Error ? e.message.match(/\(HTTP \d{1,3}\)|paused/)?.[0] : null;
          errors.push(`PropLine soccer quotes unavailable${http ? ` ${http}` : ""}`);
        } finally {
          // Counted whether it succeeded or not: an attempt spends the daily allowance.
          if (asked && key.trim()) await noteRequests(db, 1, refused);
        }
      }
      // Free matchup summaries carry provider-described injuries/rosters; no clearance inferred from absence.
      {
        const recent = await db
          .from("sports_facts")
          .select("game_id,payload")
          .eq("kind", "team_context")
          .gte("recorded_at", new Date(now - 6 * 3600000).toISOString());
        if (recent.error) throw recent.error;
        const coveredTeams = new Map<string, Set<string>>();
        for (const f of recent.data || []) {
          if (f.payload?.team_id) {
            const ids = coveredTeams.get(f.game_id) || new Set<string>();
            ids.add(f.payload.team_id);
            coveredTeams.set(f.game_id, ids);
          }
        }
        const covered = new Set(
          [...coveredTeams.entries()]
            .filter(([, ids]) => ids.size >= 2)
            .map(([id]) => id),
        );
        // College lists ~500 games a week: one `in` filter with every id overflows the request URL,
        // so attempts are read in chunks.
        const attempts: {
          game_id: string;
          attempted_at: string;
          next_attempt_at: string;
        }[] = [];
        for (let i = 0; i < games.length; i += 100) {
          const part = await db
            .from("sports_context_attempts")
            .select("game_id,attempted_at,next_attempt_at")
            .in(
              "game_id",
              games.slice(i, i + 100).map((g) => g.id),
            );
          if (part.error) throw part.error;
          attempts.push(...(part.data || []));
        }
        // Soccer pages show fixtures and prices only; no ESPN team context is collected for them.
        const due =
          sport === "soccer" ? [] : contextBatch(games, covered, attempts, now);
        if (due.length) {
          const saved = await db.from("sports_context_attempts").upsert(
            due.map((g) => ({
              game_id: g.id,
              attempted_at: new Date(now).toISOString(),
              next_attempt_at: new Date(now + 15 * 60000).toISOString(),
            })),
            { onConflict: "game_id" },
          );
          if (saved.error) throw saved.error;
        }
        for (const g of due) {
          try {
            let complete = true;
            const r = await read(summaryUrl(sport, g.provider_id));
            const payload = {
              injuries: r.data.injuries || null,
              rosters: r.data.rosters || null,
              predictor: null,
              team_statistics: r.data.boxscore?.teams || null,
              last_five: r.data.lastFiveGames || null,
              availability:
                "Provider-reported only; omissions do not confirm availability",
              goalie_confirmation:
                sport === "nhl"
                  ? "Unknown unless explicitly reported in source"
                  : null,
            };
            await rpc("ingest_sports", {
              p: {
                sport,
                source: r.source,
                facts: [{ game_id: g.id, kind: "team_context", payload }],
                details: { context_game: g.provider_id },
              },
            });
            // Roster and team season statistics are factual context, never an inferred starting lineup.
            await Promise.all(
              [g.away, g.home].flatMap((team) =>
                ["roster", "statistics"].map(async (endpoint) => {
                  try {
                    let statsSeason = g.season;
                    const get = () =>
                      read(
                        `https://site.api.espn.com/apis/site/v2/sports/${paths[sport]}/teams/${team.provider_id}/${endpoint}?season=${statsSeason}`,
                      );
                    let t;
                    try {
                      t = await get();
                    } catch (e) {
                      if (
                        endpoint !== "statistics" ||
                        sport !== "ncaab" ||
                        !String(e).includes("404")
                      )
                        throw e;
                      statsSeason = g.season - 1;
                      t = await get();
                    }
                    await rpc("ingest_sports", {
                      p: {
                        sport,
                        source: t.source,
                        facts: [
                          {
                            game_id: g.id,
                            kind:
                              endpoint === "roster" ? "roster" : "team_context",
                            payload: {
                              team_id: team.id,
                              season: statsSeason,
                              prior_season: statsSeason !== g.season,
                              scope:
                                statsSeason !== g.season
                                  ? "PRIOR SEASON provider statistics; not current-season form or a roster projection"
                                  : "Provider season context; not a confirmed lineup or opponent-adjusted forecast",
                              data: t.data,
                            },
                          },
                        ],
                      },
                    });
                  } catch (e) {
                    complete = false;
                    errors.push(`${endpoint}: ${msg(e).slice(0, 80)}`);
                  }
                }),
              ),
            );
            if (complete) {
              const saved = await db
                .from("sports_context_attempts")
                .update({
                  next_attempt_at: new Date(now + 6 * 3600000).toISOString(),
                })
                .eq("game_id", g.id);
              if (saved.error) throw saved.error;
            }
          } catch (e) {
            errors.push("context: " + msg(e).slice(0, 100));
          }
        }
        if (!errors.length)
          await rpc("sports_feed_checkpoint", {
            p_sport: sport,
            p: { last_context_at: new Date(now).toISOString() },
          });
      }
      const key = Deno.env.get("ODDS_API_KEY");
      const budget =
        settings.credits_remaining === null ||
        settings.credits_remaining > 1000;
      if (!key || !budget) {
        await rpc("sports_refresh_lease", { p_sport: sport, p_release: true });
        result[sport] = {
          games: games.length,
          status: !key ? "ODDS_NOT_CONFIGURED" : "CREDIT_RESERVE",
          errors,
        };
        continue;
      }
      // Pace line refreshes across the day's budget, counting only games a book has priced. Only the
      // latest priced tip matters, so walk today's tip times from the last one back and stop at the
      // first time slot with any market: one row per probe, so no result-size limit can hide a game.
      const todays = games.filter(
        (g) => Date.parse(g.start_time) <= etDayEnd(now),
      );
      const { priced, error: pacingError } = await pricedForPacing(
        todays,
        async (ids) => {
          const q = await db
            .from("sports_markets")
            .select("game_id")
            .in("game_id", ids)
            .gte("observed_at", new Date(now - 36 * 3600000).toISOString())
            .limit(1);
          if (q.error) throw q.error;
          return q.data?.[0]?.game_id ?? null;
        },
      );
      if (pacingError) errors.push("cadence: " + pacingError);
      // Soccer and NHL lines pace against their own share (20 of 40, 60 of 300); props spend the rest.
      const propSpent =
        PROP_CAP[sport] !== undefined
          ? propCreditsToday({ ...settings.prop_fetched }, now)
          : 0;
      const linesReserved = Math.max(
        0,
        reservedToday(settings, now) - propSpent,
      );
      const interval = linesInterval({
        now,
        games: todays,
        priced,
        cap: LINES_CAP[sport] ?? DAILY_CAP[sport],
        reserved: linesReserved,
        cost: COST[sport],
        idle: IDLE_INTERVAL[sport],
      });
      if (
        settings.lines_enabled &&
        games.length &&
        // Pacing only spaces refreshes out; this stops lines at their own share (soccer: 20 of 40).
        linesAllowed(sport, linesReserved, COST[sport]) &&
        (!settings.last_lines_at ||
          now - Date.parse(settings.last_lines_at) >= interval)
      ) {
        const mk = MARKETS[sport];
        // A refused lines reservation skips this refresh only: the sport's prop pulls draw on their
        // own share and still run.
        const reserved = await rpc("sports_reserve_credits", {
          p_sport: sport,
          p_cost: COST[sport],
        });
        if (reserved !== true)
          errors.push("Daily credit cap or reserve reached");
        else {
          const r = await read(
            `https://api.the-odds-api.com/v4/sports/${oddsKeys[sport]}/odds?apiKey=${encodeURIComponent(key)}&bookmakers=${BOOKMAKERS}&markets=${mk}&oddsFormat=american`,
          );
          const markets = normalizeMarkets(
            r.data,
            sport,
            games,
            r.source,
            Date.now(),
          );
          await rpc("ingest_sports", {
            p: {
              sport,
              source: r.source,
              markets,
              details: {
                quote_count: markets.length,
                credits_remaining: r.remaining,
              },
            },
          });
          await books(sport, r.data, games, r.source, mk, errors);
          await rpc("sports_feed_checkpoint", {
            p_sport: sport,
            p: {
              last_lines_at: new Date(now).toISOString(),
              credits_remaining: r.remaining,
            },
          });
        }
      }
      if (
        (sport === "nhl" || sport === "soccer") &&
        games.length > 0 &&
        settings.props_enabled &&
        budget
      ) {
        const cache: Record<string, any> = prunePropCache(
          { ...settings.prop_fetched },
          now,
        );
        const list = await read(
          `https://api.the-odds-api.com/v4/sports/${oddsKeys[sport]}/events?apiKey=${encodeURIComponent(key)}`,
        );
        let checked = 0;
        const listed = Array.isArray(list.data) ? list.data : [];
        const events =
          sport === "nhl"
            ? closingFirst(
                listed,
                (x: any) => Date.parse(x?.commence_time),
                (x: any) => (cache[x?.id] ? Date.parse(cache[x.id]) : null),
                (x: any) =>
                  cache[triedKey(x?.id)]
                    ? Date.parse(cache[triedKey(x.id)])
                    : null,
                now,
              )
            : listed;
        // NHL shots on goal are a server-only opt-in; off, every request is the three-market pull.
        const sog =
          sport === "nhl" && Deno.env.get("NHL_SOG_ENABLED") === "true";
        const assists = sport === "soccer" && Deno.env.get("SOCCER_ASSISTS_ENABLED") === "true";
        const dueCount = assists ? events.filter((e: any) =>
          soccerPropsDue(Date.parse(e.commence_time), now, cache[e.id] ? Date.parse(cache[e.id]) : null)
          && gameForEvent(e, games)).length : 0;
        for (const e of events) {
          const start = Date.parse(e.commence_time);
          const last = cache[e.id] ? Date.parse(cache[e.id]) : null;
          const due =
            sport === "soccer"
              ? soccerPropsDue(start, now, last)
              : nhlPropsDue(start, now, last, {
                  remainingGames: todays.length,
                  spent: propCreditsToday(cache, now),
                });
          const game = gameForEvent(e, games);
          if (!game || !due || !/^[a-zA-Z0-9_-]+$/.test(e.id)) continue;
          if (checked++ >= settings.max_prop_events) break;
          try {
            const request =
              sport === "nhl"
                ? nhlPropRequest({ sog, start, now })
                : soccerPropRequest(assists, PROP_CAP.soccer - propCreditsToday(cache, now), dueCount - checked + 1);
            const { markets, cost } = request;
            if (
              sport === "soccer" &&
              propCreditsToday(cache, now) + cost > PROP_CAP.soccer
            ) {
              errors.push("Daily soccer prop budget reached");
              break;
            }
            // NHL: early pulls give way to the final two hours of today's games when credits are short.
            if (
              sport === "nhl" &&
              !nhlPullAffordable({
                start,
                last,
                now,
                cost,
                finalCost: nhlPropRequest({ sog, start: now, now }).cost,
                spent: propCreditsToday(cache, now),
                cap: PROP_CAP.nhl,
                tried: cache[triedKey(e.id)]
                  ? Date.parse(cache[triedKey(e.id)])
                  : null,
                games: events.map((x: any) => ({
                  start: Date.parse(x?.commence_time),
                  last: cache[x?.id] ? Date.parse(cache[x.id]) : null,
                  tried: cache[triedKey(x?.id)]
                    ? Date.parse(cache[triedKey(x.id)])
                    : null,
                })),
              })
            ) {
              checked--;
              continue;
            }
            if (
              (await rpc("sports_reserve_credits", {
                p_sport: sport,
                p_cost: cost,
              })) !== true
            ) {
              errors.push("Daily prop credit cap or reserve reached");
              break;
            }
            {
              // Save the spend with the reservation, before the paid call: a failed request still
              // counts against props, never against lines.
              spendPropCredits(cache, now, cost);
              if (sport === "nhl")
                cache[triedKey(e.id)] = new Date(now).toISOString();
              await rpc("sports_feed_checkpoint", {
                p_sport: sport,
                p: { prop_fetched: cache },
              });
            }
            const r = await read(
              `https://api.the-odds-api.com/v4/sports/${oddsKeys[sport]}/events/${e.id}/odds?apiKey=${encodeURIComponent(key)}&bookmakers=${BOOKMAKERS}&markets=${markets}&oddsFormat=american`,
            );
            // Soccer player props, including FanDuel assists, are comparison quotes only.
            await storeEventProps(
              sport,
              async () => {
                if (
                  r.data?.id !== e.id ||
                  r.data?.sport_key !== oddsKeys.nhl ||
                  !Array.isArray(r.data.bookmakers) ||
                  gameForEvent(r.data, games)?.id !== game.id ||
                  r.data.bookmakers.some(
                    (book: any) =>
                      book?.key === "fanduel" &&
                      (!Array.isArray(book.markets) ||
                        book.markets.some(
                          (market: any) =>
                            market?.key === "player_goal_scorer_anytime" &&
                            !Array.isArray(market.outcomes),
                        )),
                  )
                )
                  throw Error("Invalid NHL event odds response");
                await rpc("ingest_nhl_scorer_snapshot", {
                  p_game: game.id,
                  p: {
                    sport,
                    source: r.source,
                    // Only the markets this pull asked (and paid) for.
                    markets: normalizeMarkets(
                      r.data,
                      sport,
                      games,
                      r.source,
                      Date.now(),
                    ).filter((q) => markets.split(",").includes(q.market)),
                    details: {
                      prop_event: e.id,
                      credits_remaining: r.remaining,
                    },
                  },
                });
              },
              () => books(sport, r.data, games, r.source, markets, errors),
            );
            cache[e.id] = new Date(now).toISOString();
            await rpc("sports_feed_checkpoint", {
              p_sport: sport,
              p: { prop_fetched: cache, credits_remaining: r.remaining },
            });
            if (r.remaining !== null && r.remaining <= 1000) break;
          } catch (e) {
            errors.push("props: " + msg(e).slice(0, 100));
          }
        }
      }
      result[sport] = { scheduled: inserted, games: games.length, errors };
    } catch (e) {
      errors.push(msg(e).slice(0, 150));
      result[sport] = { status: "ERROR", errors };
    }
    await rpc("sports_refresh_lease", { p_sport: sport, p_release: true });
    if (errors.length)
      await db.from("feed_runs").insert({
        provider: `sports-sync:${sport}`,
        status: "partial",
        details: { errors },
      });
  }
  return Response.json(result);
});
