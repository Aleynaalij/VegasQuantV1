/**
 * UFC lines from PropLine into fight_quotes, for the /ufc desk. Called by cron with the feed token.
 * Reads the current ESPN card, then PropLine's MMA odds (the UFC markets its sportsbooks post,
 * MMA_MARKETS, unless PROPLINE_MMA_MARKETS names others), and stores one snapshot per bout,
 * book and market.
 * Does nothing when no bout starts in the next seven days, so quiet weeks cost no credits.
 */
import { createClient } from "@supabase/supabase-js";
import { parseCard, nextCardDate } from "../../../src/lib/ufc-card.ts";
import {
  fightSnapshots,
  MMA_MARKETS,
  mmaKeys,
  readPropLine,
} from "./propline-fights.ts";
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
  {
    auth: { persistSession: false },
  },
);
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard";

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
async function espn(q = "") {
  const r = await fetch(ESPN + q, {
    headers: {
      "User-Agent": "VegasQuant/1.0 (sports research; vegasquant.app)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error(`ESPN ${r.status}`);
  return r.json();
}

Deno.serve(async (req: Request) => {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  const now = Date.now();
  const body = await req.json().catch(() => ({}));
  // Requests sent to PropLine this run, counted against the daily allowance at the end.
  let attempts = 0;
  let refused = false;
  const key = Deno.env.get("PROPLINE_API_KEY") ?? "";
  const ask = async (path: string) => {
    attempts++;
    try {
      return await readPropLine(path, key);
    } catch (e) {
      if (e instanceof PropLineLimited) refused = true;
      throw e;
    }
  };
  try {
    // Owner probe (feed token only): which MMA market keys PropLine serves. Reports keys and
    // counts, never prices or response bodies.
    if (body?.probe === true) {
      const key = Deno.env.get("PROPLINE_API_KEY") ?? "";
      const sport = /^[a-z0-9_]{1,64}$/.test(String(body.sport ?? ""))
        ? String(body.sport)
        : "mma_ufc";
      const keysIn = (v: unknown): string[] =>
        [
          ...new Set(
            JSON.stringify(v ?? null).match(/"key":"([a-z0-9_]{1,64})"/g) ?? [],
          ),
        ].map((k) => k.slice(7, -1));
      const report: Record<string, unknown> = {};
      const events = await ask(`sports/${sport}/events`).catch(
        () => null,
      );
      const first = Array.isArray(events)
        ? (events[0] as { id?: unknown })?.id
        : null;
      const paths = [`sports/${sport}/markets`, "markets"];
      if (typeof first === "string" && /^[0-9a-z_-]{1,40}$/i.test(first))
        paths.push(
          `sports/${sport}/events/${first}/markets`,
          `sports/${sport}/events/${first}/odds`,
        );
      for (const p of paths)
        report[p] = await ask(p)
          .then(keysIn)
          .catch(() => "unavailable");
      const tries = (Array.isArray(body.markets) ? body.markets : [])
        .map(String)
        .filter((m: string) => /^[a-z0-9_]{1,64}$/.test(m))
        .slice(0, 20);
      for (const m of tries) {
        report[`odds?markets=${m}`] = await ask(
          `sports/${sport}/odds?markets=${m}`,
        )
          .then((d) => {
            if (!Array.isArray(d)) return "not a list";
            type M = Record<string, unknown>;
            const found = d.flatMap((e) =>
              (
                (e as { bookmakers?: { key?: string; markets?: M[] }[] })
                  .bookmakers ?? []
              ).flatMap((b) =>
                (b.markets ?? [])
                  .filter((x) => x.key === m)
                  .map((x) => ({ book: String(b.key ?? ""), x })),
              ),
            );
            const tally = (f: (r: { book: string; x: M }) => unknown) =>
              Object.fromEntries(
                [...new Set(found.map((r) => String(f(r)).slice(0, 40)))].map(
                  (k) => [
                    k,
                    found.filter((r) => String(f(r)).slice(0, 40) === k).length,
                  ],
                ),
              );
            return {
              count: found.length,
              books: tally((r) => r.book),
              period: tally((r) => r.x.period),
              line_type: tally((r) => r.x.line_type),
              suspended: found.filter((r) => r.x.suspended_at != null).length,
              stale: found.filter(
                (r) =>
                  !(now - Date.parse(String(r.x.last_update)) <= 30 * 60000),
              ).length,
            };
          })
          .catch(() => "unavailable");
      }
      return Response.json({ probe: sport, report });
    }
    const board = await espn();
    let card = parseCard(board);
    if (
      !card ||
      !card.bouts.some((b) => b.state === "pre" && Date.parse(b.start) > now)
    ) {
      const day = nextCardDate(board, now);
      card = day ? parseCard(await espn(`?dates=${day}`)) : null;
    }
    const upcoming =
      card?.bouts.filter(
        (b) => b.state === "pre" && Date.parse(b.start) > now,
      ) ?? [];
    if (
      !card ||
      !upcoming.length ||
      Math.min(...upcoming.map((b) => Date.parse(b.start))) - now > 7 * 86400000
    )
      return Response.json({ skipped: "no card this week" });

    // PropLine refused recently: every caller waits out the same pause.
    const gate = await propLineGate(db, now);
    if (gate.until !== null)
      return Response.json({
        skipped: "PropLine paused",
        paused_until: new Date(gate.until).toISOString(),
      });
    const pinned = Deno.env.get("PROPLINE_MMA_SPORT")?.trim();
    const sports =
      pinned && /^[a-z0-9_]{1,64}$/.test(pinned)
        ? [pinned]
        : mmaKeys(await ask("sports"));
    const markets = (Deno.env.get("PROPLINE_MMA_MARKETS") ?? "")
      .split(",")
      .map((m) => m.trim())
      .filter((m) => /^[a-z0-9_]{1,64}$/.test(m));
    const q = `?markets=${(markets.length ? markets : MMA_MARKETS).join(",")}`;
    const events: unknown[] = [];
    for (const s of sports.slice(0, 3)) {
      const data = await ask(`sports/${s}/odds${q}`);
      if (Array.isArray(data)) events.push(...data);
    }
    // PropLine answered after a refusal: the next refusal starts a fresh, short pause.
    if (gate.pending) await recordRecovery(db, "fight-sync").catch(() => {});
    const snapshots = fightSnapshots(events, card, Date.now());
    const saved = snapshots.length
      ? await rpc("ingest_fight_quotes", { p: { sport: "ufc", snapshots } })
      : null;
    return Response.json({
      card: card.name,
      sports,
      events: events.length,
      bouts: new Set(snapshots.map((s) => s.bout_id)).size,
      markets: [...new Set(snapshots.map((s) => s.market))].sort(),
      books: [...new Set(snapshots.map((s) => s.book))].sort(),
      saved,
    });
  } catch (e) {
    if (e instanceof PropLineLimited) {
      const p = await recordRefusal(db, "fight-sync", e.retryAfter, Date.now()).catch(
        () => null,
      );
      return Response.json(
        { error: e.message, paused_until: p ? new Date(p.until).toISOString() : null },
        { status: 503 },
      );
    }
    const m = e instanceof Error ? e.message : "failed";
    console.error(`fight-sync: ${m.slice(0, 120)}`);
    // PropLine and ESPN errors carry no upstream body; database errors are short.
    return Response.json({ error: m.slice(0, 120) }, { status: 502 });
  } finally {
    // Counted whether they succeeded or not: an attempt spends the daily allowance.
    if (key.trim() && attempts) await noteRequests(db, attempts, refused);
  }
});
