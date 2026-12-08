// NBA results: reads ESPN's game summary for games past tip-off and hands each box score to
// public.record_nba_result, which checks it adds up and records it once it is unchanged for 3 hours.
// 3-point attempts go to public.record_nba_three_attempts, and field goals and free throws to
// public.record_nba_shooting, and per-quarter lines from the play-by-play to
// public.record_nba_player_periods, and shots, on/off and team possessions to
// public.record_nba_game_detail, once the box score is recorded.
// Writes only through those functions and feed_runs; never touches nba_games, nba_observations or NFL.
import { createClient } from "@supabase/supabase-js";
import { resultPayload, periodPayload, detailPayload, dueGames, summaryUrl, type Summary } from "./parse.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const sha = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))))
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");

async function readSummary(providerId: string) {
  const r = await fetch(summaryUrl(providerId), {
    signal: AbortSignal.timeout(18000),
    headers: { "User-Agent": "VegasQuant/1.0 (sports research; vegasquant.app)" },
  });
  if (!r.ok) throw Error(`ESPN returned ${r.status}`);
  return r.text();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return new Response("Unauthorized", { status: 401 });
  const auth = await db.rpc("feed_authorize", { p_digest: await sha(token) });
  if (auth.error || auth.data !== true) return new Response("Unauthorized", { status: 401 });
  const now = Date.now();
  const statuses: Record<string, number> = {};
  const errors: { game: string; reason: string }[] = [];
  let checked = 0;
  const threes: Record<string, number> = {};
  const recordThrees = async (payload: object) => {
    const r = await db.rpc("record_nba_three_attempts", { p: payload });
    if (r.error) throw Error(r.error.message);
    const s = r.data?.status || "UNKNOWN";
    threes[s] = (threes[s] || 0) + 1;
  };
  const shots: Record<string, number> = {};
  const recordShooting = async (payload: object) => {
    const r = await db.rpc("record_nba_shooting", { p: payload });
    if (r.error) throw Error(r.error.message);
    const s = r.data?.status || "UNKNOWN";
    shots[s] = (shots[s] || 0) + 1;
  };
  const periods: Record<string, number> = {};
  const recordPeriods = async (data: Summary, g: { provider_id: string; away_team: string; home_team: string }) => {
    const payload = periodPayload(data, g);
    if (typeof payload === "string") throw Error(payload);
    if (!payload.completed) return;
    const r = await db.rpc("record_nba_player_periods", { p: payload });
    if (r.error) throw Error(r.error.message);
    const s = r.data?.status || "UNKNOWN";
    periods[s] = (periods[s] || 0) + 1;
  };
  const details: Record<string, number> = {};
  const recordDetail = async (data: Summary, g: { provider_id: string; away_team: string; home_team: string }) => {
    const payload = detailPayload(data, g);
    if (typeof payload === "string") throw Error(payload);
    if (!payload.completed) return;
    const r = await db.rpc("record_nba_game_detail", { p: payload });
    if (r.error) throw Error(r.error.message);
    const s = r.data?.status || "UNKNOWN";
    details[s] = (details[s] || 0) + 1;
  };
  try {
    const games = await db.from("nba_games").select("id,provider_id,away_team,home_team,tipoff")
      .lte("tipoff", new Date(now - 2 * 3600000).toISOString())
      .gt("tipoff", new Date(now - 4 * 86400000).toISOString());
    if (games.error) throw games.error;
    const ids = (games.data || []).map((g) => g.id);
    const progress = ids.length
      ? await db.from("nba_result_progress").select("game_id,status,checked_at").in("game_id", ids)
      : { data: [], error: null };
    if (progress.error) throw progress.error;
    const due = dueGames(games.data || [], new Map((progress.data || []).map((p) => [p.game_id, p])), now);
    for (let i = 0; i < due.length; i += 4) {
      await Promise.all(due.slice(i, i + 4).map(async (g) => {
        try {
          const text = await readSummary(g.provider_id);
          const data = JSON.parse(text);
          const payload = resultPayload(data, g, await sha(text));
          if (typeof payload === "string") throw Error(payload);
          const saved = await db.rpc("record_nba_result", { p: payload });
          if (saved.error) throw Error(saved.error.message);
          checked++;
          const s = saved.data?.status || "UNKNOWN";
          statuses[s] = (statuses[s] || 0) + 1;
          if (payload.completed) {
            await recordThrees(payload);
            await recordShooting(payload);
            await recordPeriods(data, g).catch((e) => {
              errors.push({ game: g.provider_id, reason: ("Periods: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
            });
            await recordDetail(data, g).catch((e) => {
              errors.push({ game: g.provider_id, reason: ("Detail: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
            });
          }
        } catch (e) {
          errors.push({ game: g.provider_id, reason: (e instanceof Error ? e.message : "Result read failed").slice(0, 160) });
        }
      }));
    }
    // Recorded games from before 3-point attempts were kept: a few per run until all have them.
    const missing = await db.rpc("nba_three_attempts_missing", { p_limit: 24 });
    if (missing.error) throw missing.error;
    for (let i = 0; i < (missing.data || []).length; i += 4) {
      await Promise.all((missing.data || []).slice(i, i + 4).map(async (g: { provider_id: string; away_team: string; home_team: string }) => {
        try {
          const text = await readSummary(g.provider_id);
          const payload = resultPayload(JSON.parse(text), g, await sha(text));
          if (typeof payload === "string") throw Error(payload);
          if (payload.completed) await recordThrees(payload);
        } catch (e) {
          errors.push({ game: g.provider_id, reason: ("3PA: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
        }
      }));
    }
    // Recorded games from before field goals and free throws were kept: a few per run until all have them.
    const noShots = await db.rpc("nba_shooting_missing", { p_limit: 24 });
    if (noShots.error) throw noShots.error;
    for (let i = 0; i < (noShots.data || []).length; i += 4) {
      await Promise.all((noShots.data || []).slice(i, i + 4).map(async (g: { provider_id: string; away_team: string; home_team: string }) => {
        try {
          const text = await readSummary(g.provider_id);
          const payload = resultPayload(JSON.parse(text), g, await sha(text));
          if (typeof payload === "string") throw Error(payload);
          if (payload.completed) await recordShooting(payload);
        } catch (e) {
          errors.push({ game: g.provider_id, reason: ("FG/FT: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
        }
      }));
    }
    // Recorded games from before per-quarter lines were kept: a few per run until all have them.
    const noPeriods = await db.rpc("nba_player_periods_missing", { p_limit: 24 });
    if (noPeriods.error) throw noPeriods.error;
    for (let i = 0; i < (noPeriods.data || []).length; i += 4) {
      await Promise.all((noPeriods.data || []).slice(i, i + 4).map(async (g: { provider_id: string; away_team: string; home_team: string }) => {
        try {
          await recordPeriods(JSON.parse(await readSummary(g.provider_id)), g);
        } catch (e) {
          errors.push({ game: g.provider_id, reason: ("Periods: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
        }
      }));
    }
    // Recorded games from before shots, on/off and team possessions were kept.
    const noDetail = await db.rpc("nba_game_detail_missing", { p_limit: 24 });
    if (noDetail.error) throw noDetail.error;
    for (let i = 0; i < (noDetail.data || []).length; i += 4) {
      await Promise.all((noDetail.data || []).slice(i, i + 4).map(async (g: { provider_id: string; away_team: string; home_team: string }) => {
        try {
          await recordDetail(JSON.parse(await readSummary(g.provider_id)), g);
        } catch (e) {
          errors.push({ game: g.provider_id, reason: ("Detail: " + (e instanceof Error ? e.message : "read failed")).slice(0, 160) });
        }
      }));
    }
    await db.from("feed_runs").insert({
      provider: "ESPN NBA results",
      status: errors.length ? (checked ? "partial" : "error") : "ok",
      details: { due: due.length, checked, statuses, threes, shots, periods, details, errors },
    });
    return Response.json({ due: due.length, checked, statuses, threes, shots, periods, details, failed: errors.length });
  } catch (e) {
    await db.from("feed_runs").insert({
      provider: "ESPN NBA results",
      status: "error",
      details: { message: (e instanceof Error ? e.message : "NBA results failed").slice(0, 200), checked, statuses },
    });
    return Response.json({ error: "NBA results failed; recorded results retained" }, { status: 502 });
  }
});
