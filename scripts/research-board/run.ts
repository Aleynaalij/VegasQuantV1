// Publishes the research board: every three hours (GitHub Action research-board.yml) the strongest
// rule-passing player-prop legs on the week's NFL slate go into the legs feed as labeled research.
// The repository is public, so it prints counts only: no players, prices or keys.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx scripts/research-board/run.ts [--dry-run]
//     [--limit=N] [--per-game=N]   (manual runs only: raise the board caps, at most 60 and 12)
import { createClient } from "@supabase/supabase-js";
import { dispatchResearchBoardRelease, type Admission } from "../oddsmaker/producer-worker.ts";
import { csvRows } from "../../supabase/functions/result-sync/grade.ts";
import type { Observation } from "../../supabase/functions/result-sync/prices.ts";
import { BOARD_MARKETS, candidate, gameLegs, pickBoard, selectionKey, type BoardGame } from "./select.ts";
import { collectWeather } from "./weather";
import { scoutFactory, type Injury } from "./scouting";
import { readWeather } from "../../src/lib/nfl-weather";
import { currentTeam, ngsContext, type NgsSnapshot, type ScheduleGame } from "./ngs.ts";

const HORIZON = 7 * 86400000;
/** The validator accepts quotes up to eight hours old; stay inside it. */
const FRESH = 7 * 3600000;
const NFLVERSE = (season: number) =>
  `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv`;

export async function main(options: {shadowAdmission?: Admission} = {}) {
  const shadow=!!options.shadowAdmission;
  if(shadow&&process.argv.includes("--scheduled"))throw Error("ODDSMAKER_DURABLE_SHADOW_NOT_SCHEDULED");
  // Explicit offline synthetic shadow uses the real producer boundary before any
  // credentials, weather collection, provider requests or live client creation.
  const fixtureArg=process.argv.find(a=>a.startsWith("--oddsmaker-shadow-fixture="));
  if(fixtureArg){
    if(process.argv.includes("--scheduled"))throw Error("ODDSMAKER_SHADOW_FIXTURE_NOT_SCHEDULED");
    const path=fixtureArg.slice("--oddsmaker-shadow-fixture=".length);
    const {runSyntheticShadowFixture}=await import("../oddsmaker/synthetic-shadow-fixture.ts");
    return report(await runSyntheticShadowFixture(path));
  }
  if(process.argv.some(a=>a.startsWith("--oddsmaker-")&&a!=="--oddsmaker-mode=OFF"))throw Error("ODDSMAKER_LIVE_SHADOW_OR_ENFORCE_NOT_PROVISIONED");
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    if(shadow)throw Error("ODDSMAKER_SOURCE_READER_UNAVAILABLE");
    console.log("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured; nothing to do.");
    return;
  }
  const dry = process.argv.includes("--dry-run");
  // A release holds at most 12 candidates; the per-run cap keeps one run from flooding the feed.
  const arg = (name: string, fallback: number, max: number) => {
    const v = Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1]);
    return Number.isInteger(v) && v > 0 ? Math.min(v, max) : fallback;
  };
  const limit = arg("limit", 8, 60), perGame = arg("per-game", 3, 12);
  const db = createClient(url, key, { auth: { persistSession: false } });
  let now = Date.now();
  let skipBoard = false;
  // GitHub delays or drops scheduled runs under load, so the workflow tries hourly and a scheduled
  // run only publishes when no board has gone out for 2.5 hours: a dropped run is retried next hour.
  if (process.argv.includes("--scheduled")) {
    const last = await db
      .from("candidate_releases")
      .select("created_at")
      .like("title", "Research board ·%")
      .order("created_at", { ascending: false })
      .limit(1);
    if (last.error) throw Error("Latest board query failed");
    const at = Date.parse(last.data?.[0]?.created_at || "");
    if (Number.isFinite(at) && now - at < 150 * 60000) skipBoard = true;
  }
  const games = await db
    .from("games")
    .select("id,provider_id,away_team,home_team,away_abbreviation,home_abbreviation,kickoff,season,week,sport,venue,roof")
    .ilike("sport", "nfl")
    .eq("kickoff_tbd", false)
    .gt("kickoff", new Date(now).toISOString())
    .lte("kickoff", new Date(now + HORIZON).toISOString())
    .order("kickoff");
  if (games.error) throw Error("Game query failed");
  const upcoming = (games.data || []) as (BoardGame & {venue:string; roof:string|null})[];
  if (!upcoming.length) return report({ games: 0 });

  // Weather is refreshed even when the selection board is throttled. No production writes in dry-run.
  const weatherCounts = await collectWeather(db, upcoming, now, dry||shadow);
  if (skipBoard) return report({ skipped_recent_board: true, ...weatherCounts });
  now = Date.now();
  const slate = upcoming.filter(g => Date.parse(g.kickoff) > now + 30 * 60000);
  if (!slate.length) return report({ games: 0, ...weatherCounts });
  const context: Injury[] = [];
  for (const game of slate) {
    for (const kind of ["injury","weather"]) {
      const r=await db.from("source_observations").select("game_id,kind,source,observed_at,recorded_at,payload")
        .eq("game_id",game.id).eq("kind",kind).order("recorded_at",{ascending:false}).limit(kind==="injury"?500:20);
      if (r.error) throw Error("Scouting source query failed");
      context.push(...((r.data||[]) as Injury[]));
    }
  }
  const weather = new Map(slate.map(g=>[g.id,readWeather(g,context,now)]));
  const markets = Object.keys(BOARD_MARKETS).flatMap((m) => [m, `${m}_alternate`]);
  const observations: Observation[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await db
      .from("source_observations")
      .select("game_id,observed_at,payload")
      .eq("kind", "odds")
      .in("game_id", slate.map((g) => g.id))
      .in("payload->>market", markets)
      .gte("observed_at", new Date(now - FRESH).toISOString())
      .order("id")
      .range(from, from + 999);
    if (page.error) throw Error("Observation query failed");
    observations.push(...((page.data || []) as Observation[]));
    if ((page.data || []).length < 1000) break;
  }

  // Recent form needs the current season and the one before it.
  const seasons = [...new Set(slate.flatMap((g) => [g.season, g.season - 1]))];
  const rows: Record<string, string>[] = [];
  for (const s of seasons) {
    const r = await fetch(NFLVERSE(s));
    if (r.status === 404) continue; // a season not yet released
    if (!r.ok) throw Error("nflverse download failed");
    rows.push(...csvRows(await r.text()));
  }

  const published = await db
    .from("published_legs")
    .select("game_id,name,market")
    .in("game_id", slate.map((g) => g.id));
  if (published.error) throw Error("Published leg query failed");
  const seen = new Set(
    (published.data || []).filter((l) => l.game_id && l.name && l.market).map((l) => selectionKey(l.game_id, l.name, l.market)),
  );

  // Next Gen Stats: the latest stored snapshot of each family that covers the slate's season. Context
  // only, so a missing table or failed read leaves the board as it was.
  const ngs: NgsSnapshot[] = [];
  for (const stat of ["passing", "rushing", "receiving"] as const) {
    const r = await db
      .from("nfl_ngs_snapshots")
      .select("stat_type,rows,source_sha256,retrieved_at")
      .eq("stat_type", stat)
      .contains("seasons", [slate[0].season])
      .order("retrieved_at", { ascending: false })
      .limit(1);
    if (!r.error && r.data?.[0]) ngs.push(r.data[0] as NgsSnapshot);
  }

  // The season's schedule so far tells which defense each NGS player-week faced.
  const schedule: ScheduleGame[] = [];
  if (ngs.length) {
    const s = await db
      .from("games")
      .select("season,week,away_abbreviation,home_abbreviation")
      .ilike("sport", "nfl")
      .eq("season", slate[0].season);
    if (!s.error) schedule.push(...((s.data || []) as ScheduleGame[]));
  }

  const legs = slate.flatMap((g) => gameLegs(g, observations, rows, now));
  const scout = scoutFactory(rows,context,weather,now);
  for (const leg of legs) leg.scouting = scout(leg);
  const board = pickBoard(legs, seen, limit, perGame);
  // Research boards bind each leg to its own game explicitly; the stage only satisfies the release's
  // foreign key. Use the latest release's stage, or any challenge stage before the first release.
  const latest = await db.from("candidate_releases").select("stage_id").order("created_at", { ascending: false }).limit(1);
  let stageId: string | undefined = latest.data?.[0]?.stage_id;
  if (!stageId) {
    const any = await db.from("challenge_stages").select("id").order("stage_number").limit(1);
    stageId = any.data?.[0]?.id;
  }
  if (!stageId) throw Error("No challenge stage to publish under");

  let published_releases = 0, published_legs = 0, blocked = 0, failed = 0, attempted = 0, queued_releases=0;
  const hour = new Date(now).toISOString().slice(0, 13).replace(/[-T:]/g, "");
  for (const g of slate) {
    const mine = board.filter((l) => l.game.id === g.id);
    if (!mine.length) continue;
    if (dry) {
      published_releases++;
      published_legs += mine.length;
      continue;
    }
    attempted++;
    const release = {
      stage_id: stageId,
      title: `Research board · ${g.away_abbreviation} @ ${g.home_abbreviation}`,
      candidates: mine.map((l) => candidate(l, ngsContext({ ...l, team: currentTeam(rows, l.player, l.game.season, l.game.week) }, ngs, schedule))),
      expires_at: g.kickoff,
      publication_key: `research-board-${g.id}-${hour}`,
    };
    if(shadow&&options.shadowAdmission){
      // Only an injected private producer-role adapter can take this path. Raw
      // display names/quote projections are not independently verified Pick IDs.
      await dispatchResearchBoardRelease("SHADOW",release,{sourceRoute:"candidate_releases",independentlyVerified:false,missing:["AUTHORITATIVE_SUBJECT_ID","ORIGINAL_QUOTE_RECEIPT","AVAILABILITY_PROOF"]},()=>{throw Error("ODDSMAKER_SHADOW_WRITER_FORBIDDEN")},options.shadowAdmission);
      queued_releases++;continue;
    }
    // OFF default: exact existing live insert, no pending writes or additional reads.
    const {result:r}=await dispatchResearchBoardRelease("OFF",release,null,()=>db.from("candidate_releases").insert(release));
    // A validator rejection (23514, e.g. a quote that moved since the read) or a rerun within the
    // same hour (23505) is expected; anything else is an operational failure.
    if (r.error) {
      if (r.error.code === "23514" || r.error.code === "23505") blocked++;
      else failed++;
    } else {
      published_releases++;
      published_legs += mine.length;
    }
  }
  report({ games: slate.length, quotes: observations.length, ngs_families: ngs.length, qualifying: legs.length, injury_holds: legs.filter(l=>l.scouting?.hold).length, ...weatherCounts, published_releases, published_legs, blocked, failed, dry_run: dry,...(shadow?{queued_releases,shadow:true}:{}) });
  // Fail the run, so the workflow turns red, on any operational error or when nothing it tried publishes.
  if (failed || (attempted && !published_releases && !queued_releases)) process.exit(1);
}

function report(counts: Record<string, number | boolean>) {
  console.log(JSON.stringify(counts));
}

// Import by a separately authorized server runtime does not start a job.
if(process.argv[1]?.replace(/\\/g,"/").endsWith("scripts/research-board/run.ts"))main().catch((e) => {
  console.error(e instanceof Error ? e.message : "Research board failed");
  process.exit(1);
});
