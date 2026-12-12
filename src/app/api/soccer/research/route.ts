import { requestUser } from "@/lib/billing-server";
import { research, results } from "@/lib/epl-research";
import type { SportPage } from "@/lib/sport-contract";

const reply = (rows: unknown, status = 200) =>
  Response.json(rows, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: Request) {
  try {
    if (process.env.VQ_COMBINED_STAGE_BUILD === "1") return reply([], 403);
    const viewer = await requestUser(req);
    if (!viewer) return reply([], 401);
    const { data, error } = await viewer.db.rpc("sports_home", {
      p_sport: "soccer",
      p_days: 10,
    });
    const page = data as SportPage;
    if (
      error ||
      page?.access !== true ||
      page.sport !== "soccer" ||
      page.version !== 1
    )
      return reply([], 403);
    const rows = await viewer.db.rpc("epl_results_v1");
    if (rows.error) return reply([], 503);
    const history = results(rows.data);
    const now = Date.now();
    return reply(
      page.games.map((g) => research(history, g, now)).filter(Boolean),
    );
  } catch {
    return reply([], 503);
  }
}
