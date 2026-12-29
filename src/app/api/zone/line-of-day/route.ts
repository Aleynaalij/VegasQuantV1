import { requestUser } from "@/lib/billing-server";
import { bestReviewedLine, lineOfDayFromReviewedSelection, parseLineReviewPackets } from "@/lib/zone-line-of-day-publication.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (line: unknown, status = 200) =>
  Response.json({ line }, { status, headers: { "Cache-Control": "private, no-store", Vary: "Authorization" } });

/** Member-only exact read; never writes, calls a provider or publishes. */
export async function GET(req: Request) {
  try {
    const auth = await requestUser(req);
    if (!auth) return reply(null, 401);
    const [access, age] = await Promise.all([
      auth.db.rpc("membership_status"), auth.db.rpc("age_verification_status"),
    ]);
    if (access.error || age.error || typeof access.data?.allowed !== "boolean" ||
        typeof age.data?.required !== "boolean" || typeof age.data?.verified !== "boolean")
      return reply(null, 503);
    if (!access.data.allowed || (age.data.required && !age.data.verified)) return reply(null, 403);
    // Server-only opt-in; no packet is configured by this change.
    const packets: { game: { id: string; sport: "nhl" | "ncaab" } }[] = parseLineReviewPackets(process.env.VQ_LINE_OF_DAY_REVIEW_PACKETS);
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
      if (ids.length !== 2) return null;
      // RLS-bound lookup by exact IDs from the latest market reader; no raw payload returned to client.
      const q = await auth.db.from("sports_markets").select("id,game_id,fingerprint,observed_at,expires_at,payload").in("id", ids);
      if (q.error) throw q.error;
      return lineOfDayFromReviewedSelection(packet, page, q.data, Date.now());
    }));
    return reply(bestReviewedLine(candidates));
  } catch {
    return reply(null, 503);
  }
}
