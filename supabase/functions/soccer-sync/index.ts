import { createClient } from "@supabase/supabase-js";
import { prepareSoccerPilotBatches, soccerPilotBooks, type SoccerPilotBook } from "../../../src/lib/soccer-research.ts";

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "POST required" }, 405);
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return reply({ error: "Unauthorized" }, 401);

  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } });
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const digest = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
    const auth = await db.rpc("feed_authorize", { p_digest: digest });
    if (auth.error || auth.data !== true) return reply({ error: "Unauthorized" }, 401);

    // Optional {"book":"draftkings"}; anything else reads FanDuel. Each quote is stored under its own book.
    const requested = await request.json().then(body => body?.book, () => undefined);
    const vendorBook: SoccerPilotBook = requested === "draftkings" ? "draftkings" : "fanduel";
    const bookName = soccerPilotBooks[vendorBook];

    const key = Deno.env.get("ODDS_API_KEY");
    const matchId = Deno.env.get("SOCCER_ODDS_PILOT_MATCH_ID");
    if (Deno.env.get("SOCCER_ODDS_ENABLED") !== "true" || !key || !matchId)
      return reply({ error: "Soccer pilot is disabled" }, 409);

    const result = await db.from("soccer_matches")
      .select("id,competition_key,provider_match_id,kickoff,home:soccer_teams!soccer_matches_home_team_id_fkey(name),away:soccer_teams!soccer_matches_away_team_id_fkey(name)")
      .eq("id", matchId).eq("provider", "the-odds-api").eq("status", "scheduled")
      .gt("kickoff", new Date().toISOString()).maybeSingle();
    const game = result.data as unknown as {
      id: string; competition_key: string; provider_match_id: string; kickoff: string;
      home: { name: string }; away: { name: string };
    } | null;
    if (result.error || !game || !/^soccer_[a-z0-9_]+$/.test(game.competition_key) ||
        !/^[a-f0-9]{32}$/.test(game.provider_match_id))
      return reply({ error: "Verified pilot match unavailable" }, 409);

    const source = `https://api.the-odds-api.com/v4/sports/${game.competition_key}/events/${game.provider_match_id}/odds`;
    const url = new URL(source);
    url.search = new URLSearchParams({
      apiKey: key, bookmakers: vendorBook, oddsFormat: "american",
      markets: "totals,alternate_totals_corners,alternate_totals_cards",
    }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) return reply({ error: "Soccer odds provider unavailable" }, 502);
    const event = await response.json();
    if (event.id !== game.provider_match_id || event.sport_key !== game.competition_key ||
        event.home_team !== game.home?.name || event.away_team !== game.away?.name ||
        Date.parse(event.commence_time) !== Date.parse(game.kickoff) || !Array.isArray(event.bookmakers))
      return reply({ error: "Soccer event identity or response unverified" }, 502);

    const books = event.bookmakers.filter((book: { key: string }) => book.key === vendorBook);
    if (books.length !== 1 || !Array.isArray(books[0].markets))
      return reply({ error: `${bookName} market snapshot unavailable` }, 502);

    const snapshot = prepareSoccerPilotBatches(books[0], Date.now());
    if (!snapshot.ok) {
      console.warn(JSON.stringify({ event: "soccer_pilot_rejected", ...snapshot }));
      return reply({ error: "Soccer quote time or market unverified", ...snapshot }, 502);
    }

    // Counts only (no prices, players, URL or key): enough to tell an absent market from
    // one whose outcomes were all left out, and why.
    const diagnostics = snapshot.batches.map(({ market, quotes, diagnostics }) =>
      ({ market, eligible: quotes.length, ...diagnostics }));
    const { skipped } = snapshot;
    console.log(JSON.stringify({ event: "soccer_pilot_batches", book: bookName, diagnostics, skipped }));

    let inserted = 0;
    for (const { market, observedAt, quotes } of snapshot.batches) {
      const saved = await db.rpc("ingest_soccer_quotes", {
        p_match: game.id, p_market: market, p_observed: observedAt,
        p_source: source, p_quotes: quotes, p_book: bookName,
      });
      if (saved.error) return reply({ error: "Soccer quote storage rejected the batch" }, 503);
      inserted += Number(saved.data);
    }
    return reply({ book: bookName, inserted, diagnostics, skipped });
  } catch {
    return reply({ error: "Soccer sync unavailable" }, 503);
  }
});
