/**
 * Boxing lines, every minute by cron with the feed token (Mike, Dec 12: "add live lines to boxing
 * too"). One PropLine request (sports/boxing/odds, our books, moneyline, total rounds and goes the
 * distance) gives the bouts, their pregame prices and, for bouts in the ring, the live prices:
 *  - bouts -> boxing_bouts (the public schedule: two names, a start time, live or not);
 *  - pregame prices -> fight_quotes (sport 'boxing'), members only;
 *  - in-fight moneyline and rounds total -> live_quotes (sport 'boxing'), members only.
 * The request is made on the pregame refresh minutes (:07, :27, :47) and otherwise only while a
 * bout is due or under way, so a quiet week costs three requests an hour. While PropLine is paused
 * after a refusal (live-sync/propline-gate.ts) nothing is asked.
 */
import { createClient } from "@supabase/supabase-js";
import { fightSnapshots, readPropLine } from "../fight-sync/propline-fights.ts";
import { BOOKS, liveSnapshots } from "../live-sync/propline-live.ts";
import {
  noteRequests,
  propLineGate,
  PropLineLimited,
  recordRecovery,
  recordRefusal,
} from "../live-sync/propline-gate.ts";
import {
  AHEAD,
  BEHIND,
  BOXING_KEY,
  BOXING_MARKETS,
  boxingBouts,
  boxingCard,
  boxingDue,
  boxingLive,
} from "./propline-boxing.ts";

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

Deno.serve(async (req: Request) => {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  const body = await req.json().catch(() => ({}));
  const now = Date.now();
  try {
    const refresh =
      body?.refresh === true || new Date(now).getUTCMinutes() % 20 === 7;
    const stored = await db
      .from("boxing_bouts")
      .select("starts_at,seen_at")
      .gte("starts_at", new Date(now - BEHIND).toISOString())
      .lte("starts_at", new Date(now + 15 * 60000).toISOString());
    if (stored.error) throw Error(stored.error.message);
    if (!boxingDue(stored.data ?? [], now, refresh))
      return Response.json({ skipped: "no bout due" });
    const gate = await propLineGate(db, now);
    if (gate.until !== null)
      return Response.json({
        skipped: "PropLine paused",
        paused_until: new Date(gate.until).toISOString(),
      });

    const books = [...new Set(Object.keys(BOOKS))].join(",");
    const key = Deno.env.get("PROPLINE_API_KEY") ?? "";
    let data: unknown;
    let refused = false;
    try {
      data = await readPropLine(
        `sports/${BOXING_KEY}/odds?markets=${BOXING_MARKETS.join(",")}&bookmakers=${books}`,
        key,
      );
    } catch (e) {
      refused = e instanceof PropLineLimited;
      throw e;
    } finally {
      // Counted against the daily allowance whether it succeeded or not.
      if (key.trim()) await noteRequests(db, 1, refused);
    }
    // PropLine answered after a refusal: the next refusal starts a fresh, short pause.
    if (gate.pending) await recordRecovery(db, "boxing-sync").catch(() => {});
    const at = Date.now();
    const bouts = boxingBouts(data, at);
    const seen = new Date(at).toISOString();
    if (bouts.length) {
      const up = await db.from("boxing_bouts").upsert(
        bouts.map((b) => ({ ...b, seen_at: seen })),
        { onConflict: "id" },
      );
      if (up.error) throw Error(up.error.message);
    }
    // A bout PropLine no longer lists is over or off: it leaves the desk at once rather than
    // falling back into the upcoming list.
    const gone = await db.from("boxing_bouts").delete().lt("seen_at", seen);
    if (gone.error) throw Error(gone.error.message);

    const events = data as unknown[];
    const pregame = bouts
      .filter((b) => !b.live && Date.parse(b.starts_at) <= at + AHEAD)
      .flatMap((b) => fightSnapshots(events, boxingCard(b), at, true));
    const fight = pregame.length
      ? await rpc("ingest_fight_quotes", {
          p: { sport: "boxing", snapshots: pregame },
        })
      : null;
    const live = liveSnapshots(events, boxingLive(bouts), at, "boxing");
    const inplay = live.length
      ? await rpc("ingest_live_quotes", {
          p: { sport: "boxing", snapshots: live },
        })
      : null;
    return Response.json({
      bouts: bouts.length,
      live: bouts.filter((b) => b.live).length,
      pregame: {
        bouts: new Set(pregame.map((s) => s.bout_id)).size,
        markets: [...new Set(pregame.map((s) => s.market))].sort(),
        books: [...new Set(pregame.map((s) => s.book))].sort(),
        saved: fight,
      },
      inplay: {
        bouts: new Set(live.map((s) => s.game_id)).size,
        suspended: live.filter((s) => s.suspended).length,
        saved: inplay,
      },
    });
  } catch (e) {
    if (e instanceof PropLineLimited) {
      const p = await recordRefusal(db, "boxing-sync", e.retryAfter, Date.now()).catch(
        () => null,
      );
      return Response.json(
        { error: e.message, paused_until: p ? new Date(p.until).toISOString() : null },
        { status: 503 },
      );
    }
    // PropLine errors carry no upstream body; database errors are short.
    const m = e instanceof Error ? e.message : "failed";
    console.error(`boxing-sync: ${m.slice(0, 120)}`);
    return Response.json({ error: m.slice(0, 120) }, { status: 502 });
  }
});
