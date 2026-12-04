import { requestUser } from "@/lib/billing-server";
import { historicalReplay } from "@/lib/game-sim/historical-replay";

const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });

export async function GET(req: Request) {
  if (process.env.VERCEL_ENV === "production" || process.env.NFL_HISTORICAL_REPLAY_REVIEW !== "1")
    return reply({ error: "Replay review is unavailable." }, 404);

  try {
    const auth = await requestUser(req);
    if (!auth) return reply({ error: "Sign in required." }, 401);
    const admin = await auth.db.rpc("is_admin");
    if (admin.error || admin.data !== true)
      return reply({ error: "Admin review access required." }, 403);

    const params = new URL(req.url).searchParams;
    const gameId = params.get("game_id");
    if (!gameId || !/^[a-zA-Z0-9_-]{1,100}$/.test(gameId))
      return reply({ error: "Invalid game ID." }, 400);

    return reply(historicalReplay(gameId, params.get("fixture") === "1"));
  } catch {
    return reply({ error: "Replay review is unavailable." }, 503);
  }
}
