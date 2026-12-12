/**
 * Private Premier League over/under paper-trading log (admin-only; nothing reaches members).
 * Every 15 minutes: add finished matches to the model's history, log the model's over/under 2.5
 * call for matches about to kick off (once both XIs are out, or 20 minutes before), and grade
 * logged calls after full time. POST {"backfill":{"from":"YYYY-MM-DD","to":"YYYY-MM-DD"}} (at most
 * 60 days) loads past seasons into the history from ESPN's public match summaries.
 */
import { appearances } from "./appearances.ts";
import { createClient } from "@supabase/supabase-js";
import {
  MODEL_VERSION,
  PARAMS,
  chooseRef,
  decide,
  fit,
  missingRegulars,
  parseSummary,
  predict,
  readyToLog,
  settle,
  type ModelMatch,
  type Quote,
} from "./model.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1";
const msg = (e: unknown) =>
  e instanceof Error ? e.message : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);

async function rpc(name: string, args?: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function espn(path: string) {
  const r = await fetch(`${ESPN}/${path}`, {
    headers: { "User-Agent": "VegasQuant/1.0 (sports research; vegasquant.app)", Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error(`ESPN ${r.status}`);
  return r.json();
}
const summary = (id: string) => espn(`summary?event=${encodeURIComponent(id)}`).then(parseSummary);

/** Runs `fn` over `items`, `n` at a time; failures are collected, not thrown. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>, errors: string[]) {
  const out: (R | null)[] = [];
  for (let i = 0; i < items.length; i += n) {
    const rs = await Promise.allSettled(items.slice(i, i + n).map(fn));
    for (const r of rs) {
      if (r.status === "fulfilled") out.push(r.value);
      else {
        out.push(null);
        errors.push(msg(r.reason).slice(0, 100));
      }
    }
  }
  return out;
}

type Parsed = NonNullable<ReturnType<typeof parseSummary>>;
const historyRow = (espnId: string, m: Parsed) => ({
  espn_id: espnId,
  kickoff: new Date(m.kickoff).toISOString(),
  home: m.home,
  away: m.away,
  hg: m.hg,
  ag: m.ag,
  hs: m.hs,
  as: m.as,
  hst: m.hst,
  ast: m.ast,
  red: m.red,
  home_xi: m.homeXI,
  away_xi: m.awayXI,
});
const finished = (m: Parsed | null): m is Parsed => !!m && m.completed && Number.isInteger(m.hg) && Number.isInteger(m.ag);

async function backfill(from: string, to: string) {
  const start = Date.parse(from + "T00:00:00Z"), end = Date.parse(to + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 60 * 86400000)
    return Response.json({ error: "backfill needs from <= to, at most 60 days apart" }, { status: 400 });
  const errors: string[] = [];
  const days: string[] = [];
  for (let t = start; t <= end; t += 86400000) days.push(new Date(t).toISOString().slice(0, 10).replaceAll("-", ""));
  const boards = await pool(days, 5, (d) => espn(`scoreboard?dates=${d}`), errors);
  const ids = [...new Set(boards.flatMap((b: any) => (b?.events ?? []).map((e: any) => String(e.id))))];
  const parsed = await pool(ids, 5, summary, errors);
  const matches = ids.flatMap((id, i) => (finished(parsed[i]) ? [historyRow(id, parsed[i]!)] : []));
  const saved = matches.length ? await rpc("soccer_paper_save", { p: { matches } }) : { matches: 0 };
  return Response.json({ days: days.length, events: ids.length, saved, errors: errors.slice(0, 10) });
}

Deno.serve(async (req: Request) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token || (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true)
    return new Response("Unauthorized", { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (body?.backfill) return backfill(String(body.backfill.from), String(body.backfill.to));

  const errors: string[] = [];
  const now = Date.now();

  // Only an explicitly authorized maintenance request reads additional summaries.
  if (body?.playerHistory === true) {
    const omit = Array.isArray(body.omit) ? body.omit.filter((id: unknown)=>typeof id==="string" && /^\d{6,12}$/.test(id)).slice(0,400) : [];
    const ids:string[] = await rpc("epl_form_missing",{omit});
    const parsed = await pool(ids, 3, async id => appearances(await espn("summary?event="+encodeURIComponent(id)),id), errors);
    const batch = parsed.filter(Boolean);
    const saved = batch.length ? await rpc("epl_form_save",{batch}) : 0;
    return Response.json({requested:ids.length,saved,unverified:ids.filter((_,i)=>!parsed[i]),errors});
  }

  const work = await rpc("soccer_paper_work");
  // 1. Finished matches into the history.
  const missing: string[] = work.missing ?? [];
  const batch:NonNullable<ReturnType<typeof appearances>>[]=[];
  const done = await pool(missing, 5, async id=>{
    const raw=await espn("summary?event="+encodeURIComponent(id));
    const parsed=parseSummary(raw);
    if(finished(parsed)){
      try{
        const record=appearances(raw,id);
        if(record)batch.push(record);
        else errors.push("Player stats unavailable "+id);
      }catch{errors.push("Invalid player stats "+id)}
    }
    return parsed;
  }, errors);
  const matches = missing.flatMap((id, i) => (finished(done[i]) ? [historyRow(id, done[i]!)] : []));

  const history: ModelMatch[] = [...(work.history ?? []), ...matches].map((h: any) => ({
    kickoff: Date.parse(h.kickoff),
    home: h.home,
    away: h.away,
    hg: h.hg,
    ag: h.ag,
    hs: h.hs,
    as: h.as,
    hst: h.hst,
    ast: h.ast,
    red: !!h.red,
    homeXI: h.home_xi ?? [],
    awayXI: h.away_xi ?? [],
  }));

  // 2. Calls for matches about to kick off.
  const upcoming: any[] = work.upcoming ?? [];
  const live = await pool(upcoming.map((u) => u.espn_id), 5, summary, errors);
  const ready = upcoming.flatMap((u, i) => {
    const s = live[i];
    const kickoff = Date.parse(u.kickoff);
    const homeXI = s?.homeXI ?? [], awayXI = s?.awayXI ?? [];
    return readyToLog(kickoff, now, homeXI, awayXI) ? [{ ...u, kickoffMs: kickoff, homeXI, awayXI }] : [];
  });
  const trades: Record<string, unknown>[] = [];
  if (ready.length) {
    if (history.length < 300) errors.push(`history has ${history.length} matches; calls skipped until backfill`);
    else {
      const miss = new Map<ModelMatch, [number | null, number | null]>();
      for (const m of history)
        miss.set(m, [missingRegulars(history, m.home, m.kickoff, m.homeXI), missingRegulars(history, m.away, m.kickoff, m.awayXI)]);
      const model = fit(history, now, (m) => miss.get(m)!);
      for (const u of ready) {
        const hm = missingRegulars(history, u.home, u.kickoffMs, u.homeXI);
        const am = missingRegulars(history, u.away, u.kickoffMs, u.awayXI);
        const p = predict(model, u.home, u.away, hm, am);
        const prices: Quote[] = u.prices ?? [];
        const ref = chooseRef(prices);
        const d = decide(p.pOver, ref?.over ?? null, ref?.under ?? null);
        trades.push({
          game_id: u.game_id,
          espn_id: u.espn_id,
          kickoff: u.kickoff,
          home: u.home,
          away: u.away,
          lineups_confirmed: u.homeXI.length === 11 && u.awayXI.length === 11,
          home_missing: hm,
          away_missing: am,
          lam_home: p.lambdaHome,
          lam_away: p.lambdaAway,
          p_over: p.pOver,
          prices,
          ref_book: ref?.book ?? null,
          ref_over: ref?.over ?? null,
          ref_under: ref?.under ?? null,
          pick: d.pick,
          edge: d.edge,
          model: {
            version: MODEL_VERSION,
            params: PARAMS,
            history: history.length,
            teams: model.n,
            known: [model.teams.has(u.home), model.teams.has(u.away)],
            shot_coef: model.coef,
          },
        });
      }
    }
  }

  // 3. Grades for logged calls whose result is now in the history (this run's additions next time).
  const grades = (work.ungraded ?? []).map((g: any) => ({ game_id: g.game_id, hg: g.hg, ag: g.ag, ...settle(g.pick, g.price, g.hg, g.ag) }));

  const saved = matches.length || trades.length || grades.length ? await rpc("soccer_paper_save", { p: { matches, trades, grades } }) : null;
  if(batch.length){
    try{await rpc("epl_form_save",{batch})}
    catch{errors.push("Player history save unavailable")}
  }
  if (errors.length)
    await db.from("feed_runs").insert({ provider: "soccer-paper", status: "partial", details: { errors: errors.slice(0, 20) } });
  return Response.json({ history: history.length, ready: ready.length, saved, errors: errors.slice(0, 10) });
});
