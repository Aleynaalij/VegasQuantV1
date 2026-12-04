import { createClient } from "@supabase/supabase-js";
import { soccerTotalQuotes } from "../../../src/lib/soccer-research.ts";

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
      apiKey: key, bookmakers: "fanduel", oddsFormat: "american",
      markets: "totals,alternate_totals_corners",
    }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) return reply({ error: "Soccer odds provider unavailable" }, 502);
    const event = await response.json();
    if (event.id !== game.provider_match_id || event.sport_key !== game.competition_key ||
        event.home_team !== game.home?.name || event.away_team !== game.away?.name ||
        Date.parse(event.commence_time) !== Date.parse(game.kickoff) || !Array.isArray(event.bookmakers))
      return reply({ error: "Soccer event identity or response unverified" }, 502);

    const books = event.bookmakers.filter((book: { key: string }) => book.key === "fanduel");
    if (books.length !== 1 || !Array.isArray(books[0].markets))
      return reply({ error: "FanDuel market snapshot unavailable" }, 502);

    let inserted = 0;
    for (const [vendor, market] of [["totals", "match_goals"], ["alternate_totals_corners", "match_corners"]]) {
      const matching = books[0].markets.filter((item: { key: string }) => item.key === vendor);
      if (matching.length > 1) return reply({ error: "Ambiguous FanDuel market snapshot" }, 502);
      const item = matching[0];
      const observed = Date.parse(item?.last_update ?? books[0].last_update);
      if (!Number.isFinite(observed) || observed > Date.now() || observed < Date.now() - 3 * 3600000 ||
          (item && !Array.isArray(item.outcomes)))
        return reply({ error: "Soccer quote time or market unverified" }, 502);
      const quotes = soccerTotalQuotes(vendor, item?.outcomes ?? []).map(line => ({
        line: line.line, over_price: line.over, under_price: line.under,
      }));
      const saved = await db.rpc("ingest_soccer_quotes", {
        p_match: game.id, p_market: market, p_observed: new Date(observed).toISOString(),
        p_source: source, p_quotes: quotes,
      });
      if (saved.error) return reply({ error: "Soccer quote storage rejected the batch" }, 503);
      inserted += Number(saved.data);
    }
    return reply({ inserted });
  } catch {
    return reply({ error: "Soccer sync unavailable" }, 503);
  }
});
