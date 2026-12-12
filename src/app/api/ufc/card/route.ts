import { NextResponse } from "next/server";
import {
  nextCardDate,
  parseCard,
  withProfile,
  type FightCard,
} from "@/lib/ufc-card";

const BASE = "https://site.api.espn.com/apis";
const get = async (url: string, revalidate: number) => {
  const r = await fetch(url, {
    next: { revalidate },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error("unavailable");
  return r.json();
};

// The current UFC card from ESPN's public feed, with each fighter's profile (headshot, tale of the
// tape, last five fights). Cached 30 seconds at the edge so live fights and results land fast; a card
// that finished more than twelve hours ago gives way to the next one on ESPN's calendar.
export async function GET() {
  try {
    const now = Date.now();
    const board = await get(`${BASE}/site/v2/sports/mma/ufc/scoreboard`, 30);
    let card = parseCard(board);
    const done =
      !card ||
      (card.bouts.every((b) => b.state === "post") &&
        Math.max(...card.bouts.map((b) => Date.parse(b.start))) + 12 * 3600000 <
          now);
    if (done) {
      const day = nextCardDate(board, now);
      if (day)
        card =
          parseCard(
            await get(
              `${BASE}/site/v2/sports/mma/ufc/scoreboard?dates=${day}`,
              600,
            ),
          ) ?? card;
    }
    if (!card) return NextResponse.json({ card: null, source: "ESPN" });
    const filled: FightCard = { ...card, bouts: [] };
    const fighters = card.bouts.flatMap((b) => b.fighters);
    const profiles = new Map<string, unknown>();
    for (let i = 0; i < fighters.length; i += 8) {
      const batch = fighters.slice(i, i + 8);
      const got = await Promise.allSettled(
        batch.map((f) =>
          get(`${BASE}/common/v3/sports/mma/ufc/athletes/${f.id}`, 3600),
        ),
      );
      got.forEach(
        (g, j) =>
          g.status === "fulfilled" && profiles.set(batch[j].id, g.value),
      );
    }
    filled.bouts = card.bouts.map((b) => ({
      ...b,
      fighters: b.fighters.map((f) =>
        profiles.has(f.id) ? withProfile(f, profiles.get(f.id)) : f,
      ) as typeof b.fighters,
    }));
    return NextResponse.json(
      { card: filled, source: "ESPN", fetchedAt: new Date(now).toISOString() },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "Fight card unavailable" },
      { status: 503 },
    );
  }
}
