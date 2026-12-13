import { unstable_cache } from "next/cache";
import {
  competitions,
  weekDays,
  type Competition,
} from "@/lib/soccer-competitions";
import { loadBoard, readDay } from "@/lib/soccer-scoreboard";

const readFresh = (league: Competition, date: string) =>
  readDay(league, date, (url, init) =>
    fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(7500),
    }),
  );
// Share only normalized public fixtures. Cache keys include competition and day.
const cached = (seconds: number) =>
  unstable_cache(
    async (league: Competition, date: string) => ({
      timestamp: Date.now(),
      games: await readFresh(league, date),
    }),
    ["soccer-board-v1", String(seconds)],
    { revalidate: seconds },
  );
const current = cached(60),
  schedule = cached(3600);

export async function GET(req: Request) {
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1")
    return new Response(null, { status: 403 });
  const q = new URL(req.url).searchParams;
  const league = competitions.find(([id]) => id === q.get("league"))?.[0];
  const week = q.get("week") ?? "0";
  if (
    !league ||
    league === "eng.1" ||
    !["-1", "0", "1", "2", "3"].includes(week)
  )
    return new Response(null, { status: 400 });
  const now = Date.now(),
    today = weekDays(now, 0)[0];
  const board = await loadBoard(
    league,
    weekDays(now, Number(week)),
    async (id, date) => {
      const { games, timestamp } = await (date === today ? current : schedule)(
        id,
        date,
      );
      // The cache serves its old entry while it refreshes in the background, so the first visit
      // after a quiet spell got days hours old. Those were dropped as missing and a whole league
      // read "Schedule unavailable" (audit, Dec 12); read a stale day straight from ESPN instead.
      if (now - timestamp > (date === today ? 180000 : 7200000))
        return readFresh(id, date);
      return games;
    },
  );
  return Response.json(board, {
    status: board.missing.length === 7 ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
