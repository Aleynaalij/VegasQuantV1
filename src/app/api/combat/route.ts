import { boxingCalendarWithReviewedCard } from "@/lib/boxing-reviewed-facts";
import { boxingReviewedResults } from "@/lib/boxing-reviewed-events";
import {
  boxingSchedule,
  directory,
  headlines,
  profileUrl,
  scheduleUrl,
  ufcCalendar,
  ufcResults,
  type Coverage,
} from "@/lib/combat-coverage";

const board =
  "https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard";
async function read<T>(
  url: string,
  parse: (raw: string) => T[],
  ttl = 900,
): Promise<T[]> {
  try {
    const r = await fetch(url, {
      next: { revalidate: ttl },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return [];
    const raw = await r.text();
    return raw.length <= 2000000 ? parse(raw) : [];
  } catch {
    return [];
  }
}
const stamp = (time: number) =>
  new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
export async function GET(req: Request) {
  const sport = new URL(req.url).searchParams.get("sport");
  if (sport !== "boxing" && sport !== "ufc")
    return new Response(null, { status: 400 });
  const now = Date.now();
  const boxing = sport === "boxing";
  const [primary, secondary, calendar, results, profiles] = await Promise.all([
    boxing
      ? read(
          "https://www.boxingscene.com/rss",
          (s) => headlines(s, "BoxingScene", "www.boxingscene.com", now),
          1800,
        )
      : read("https://www.ufc.com/rss/news", (s) =>
          headlines(s, "UFC", "www.ufc.com", now).filter(
            (r) =>
              !(/\bboxing\b/i.test(r.title) || r.url.includes("zuffa-boxing")),
          ),
        ),
    boxing
      ? read("https://www.espn.com/espn/rss/boxing/news", (s) =>
          headlines(s, "ESPN", "www.espn.com", now).filter(
            (r) => r.url !== scheduleUrl && r.url !== profileUrl,
          ),
        )
      : read("https://www.espn.com/espn/rss/mma/news", (s) =>
          headlines(s, "ESPN MMA", "www.espn.com", now).filter((r) =>
            /\bUFC\b/i.test(r.title),
          ),
        ),
    boxing
      ? read(scheduleUrl, (s) => boxingSchedule(s, now), 3600)
      : read(board, (s) => ufcCalendar(JSON.parse(s), now), 600),
    boxing
      ? []
      : read(
          board + "?dates=" + stamp(now - 42 * 86400000) + "-" + stamp(now),
          (s) => ufcResults(JSON.parse(s), now),
          600,
        ),
    boxing ? read(profileUrl, directory, 86400) : [],
  ]);
  const news = [
    ...new Map([...primary, ...secondary].map((i) => [i.url, i])).values(),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const data: Coverage = {
    news,
    calendar: boxing ? boxingCalendarWithReviewedCard(calendar, now) : calendar,
    results: boxing
      ? boxingReviewedResults(now)
      : results,
    profiles,
  };
  return Response.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60",
    },
  });
}
