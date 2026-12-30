import { requestUser } from "@/lib/billing-server";
import { bestReviewedLine, lineOfDayFromReviewedSelection, parseLineReviewPackets } from "@/lib/zone-line-of-day-publication.mjs";

import { nbaEditorialLine, parseNBAPropPacket } from "@/lib/zone-line-of-day-nba-prop.mjs";
import { publishedLineOfDay } from "@/lib/zone-line-of-day-published.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const respond = (line: unknown, status = 200) =>
  Response.json({ line }, { status, headers: { "Cache-Control": "private, no-store", Vary: "Authorization" } });

/** Member-only exact read; never writes, calls a provider or publishes. */
export async function GET(req: Request) {
  // Fallback for every "no reviewed line" answer: today's latest published editorial pick,
  // shown until midnight ET. Read in parallel with the member checks; used only after they pass.
  let published: PromiseLike<unknown[] | null> = Promise.resolve(null);
  const reply = async (line: unknown, status = 200) =>
    respond(line ?? (status === 200 ? publishedLineOfDay(await published, Date.now()) : null), status);
  try {
    const auth = await requestUser(req);
    if (!auth) return reply(null, 401);
    published = auth.db.from("nba_editorial_picks")
      .select("id,game_id,player,market,direction,line,odds,book,rationale,published_at,supersedes_id,game:nba_games!inner(id,provider_id,away_team,home_team,tipoff,status)")
      .gte("published_at", new Date(Date.now() - 36 * 3600000).toISOString())
      .order("published_at", { ascending: false }).limit(25)
      .then(r => (r.error ? null : (r.data as unknown[])), () => null);
    const [access, age] = await Promise.all([
      auth.db.rpc("membership_status"), auth.db.rpc("age_verification_status"),
    ]);
    if (access.error || age.error || typeof access.data?.allowed !== "boolean" ||
        typeof age.data?.required !== "boolean" || typeof age.data?.verified !== "boolean")
      return reply(null, 503);
    if (!access.data.allowed || (age.data.required && !age.data.verified)) return reply(null, 403);
    // Explicit, separate single NBA editorial opt-in. An invalid or expired NBA
    // packet cannot silently fall back to a team-moneyline selection.
    const nbaConfigured = process.env.VQ_LINE_OF_DAY_NBA_PROP_REVIEW;
    if (nbaConfigured !== undefined) {
      const packet = parseNBAPropPacket(nbaConfigured);
      if (!packet) return reply(null);
      const columns = "id,game_id,provider,kind,source,observed_at,recorded_at,fingerprint,payload";
      const [pub, superseded, game, original, reviewed, latest, injury, history] = await Promise.all([
        auth.db.from("nba_editorial_picks").select("id,publication_key,game_id,quote_observation_id,player,market,direction,line,odds,book,analysis_kind,rationale,risk,unknowns,evidence,supersedes_id,published_at,expires_at,quote_observed_at,quote_recorded_at,quote_source_url").eq("game_id", packet.game.id).eq("player", packet.player).eq("market", packet.market).order("published_at", { ascending: false }).limit(2),
        auth.db.from("nba_editorial_picks").select("id").eq("supersedes_id", packet.selectionId).limit(1),
        auth.db.from("nba_games").select("id,provider_id,away_team,home_team,away_abbreviation,home_abbreviation,tipoff,tipoff_tbd,status,away_score,home_score,source").eq("id", packet.game.id).maybeSingle(),
        auth.db.from("nba_observations").select(columns).eq("id", packet.originalQuote.id).maybeSingle(),
        auth.db.from("nba_observations").select(columns).eq("id", packet.reviewedQuote.id).maybeSingle(),
        auth.db.from("nba_observations").select(columns).eq("game_id", packet.game.id).eq("kind", "prop").eq("provider", "The Odds API NBA props").filter("payload->>market", "eq", packet.market).filter("payload->>book", "eq", "FanDuel").order("observed_at", { ascending: false, nullsFirst: false }).order("recorded_at", { ascending: false }).limit(2),
        auth.db.from("nba_observations").select("id,payload").eq("game_id", packet.game.id).eq("kind", "injury").filter("payload->>player", "eq", packet.player).gt("recorded_at", packet.availability.checkedAt).limit(20),
        auth.db.from("nba_player_results").select("game_id,athlete_id,player,team,played").eq("game_id", packet.historyGameId).eq("athlete_id", packet.athleteId).maybeSingle(),
      ]);
      if ([pub, superseded, game, original, reviewed, latest, injury, history].some(r=>r.error)) return reply(null, 503);
      if (superseded.data?.length || !pub.data?.length || pub.data[0].id !== packet.selectionId ||
          (pub.data.length === 2 && Date.parse(pub.data[0].published_at) <= Date.parse(pub.data[1].published_at))) return reply(null);
      return reply(nbaEditorialLine(packet, pub.data[0], game.data, original.data, reviewed.data, latest.data, injury.data, history.data, Date.now()));
    }
    // Server-only opt-in; no packet is configured by this change.
    const packets: { game: { id: string; sport: "nhl" | "ncaab" }; expectedQuoteIds?: string[] }[] = parseLineReviewPackets(process.env.VQ_LINE_OF_DAY_REVIEW_PACKETS);
    if (!packets.length) return reply(null);
    const sports = [...new Set(packets.map(p => p.game.sport))];
    const result = await Promise.all(sports.map(async sport => ({
      sport, read: await auth.db.rpc("sports_home", { p_sport: sport, p_days: 1 }),
    })));
    if (result.some(x => x.read.error)) return reply(null, 503);
    const candidates = await Promise.all(packets.map(async packet => {
      const page = result.find(x => x.sport === packet.game.sport)?.read.data;
      const ids = Array.isArray(page?.markets)
        ? page.markets.filter((x: { game_id?: string; market?: string; book?: string }) =>
          x.game_id === packet.game.id && x.market === "h2h" && x.book === "FanDuel").map((x: { id: string }) => x.id)
        : [];
      if (ids.length !== 2 || !Array.isArray(packet.expectedQuoteIds) || packet.expectedQuoteIds.length !== 2 ||
        !packet.expectedQuoteIds.every(id => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) return null;
      const quoteIds = [...new Set([...ids, ...packet.expectedQuoteIds])];
      // RLS-bound bounded lookup of original + latest IDs from the reviewed packet and latest market reader; no raw payload returned to client.
      const q = await auth.db.from("sports_markets").select("id,game_id,fingerprint,observed_at,expires_at,payload").in("id", quoteIds);
      if (q.error) throw q.error;
      return lineOfDayFromReviewedSelection(packet, page, q.data, Date.now());
    }));
    return reply(bestReviewedLine(candidates));
  } catch {
    return reply(null, 503);
  }
}
