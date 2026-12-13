import { notFound } from "next/navigation";
import { Shell } from "@/components/ui";
import SoccerMatch from "@/components/sport/soccer-match";
import { competitions } from "@/lib/soccer-competitions";
import {
  parseSoccerMatch,
  soccerEventId,
  soccerLeague,
} from "@/lib/soccer-match";

export const metadata = {
  title: "Soccer match | Vegas Quant",
  description:
    "Reported score, goals, cards and team stats for one soccer match.",
};

// One match from ESPN's public summary, shared by every visitor for a minute.
export default async function Page({
  params,
}: {
  params: Promise<{ league: string; event: string }>;
}) {
  const p = await params;
  const league = soccerLeague(p.league);
  const event = soccerEventId(p.event);
  if (!league || !event) notFound();
  let match = null;
  try {
    const r = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${event}`,
      { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) },
    );
    if (r.ok)
      match = parseSoccerMatch(
        await r.json(),
        league,
        event,
        new Date().toISOString(),
      );
  } catch {
    match = null;
  }
  return (
    <Shell active="home" soccer>
      <SoccerMatch
        match={match}
        leagueName={competitions.find(([id]) => id === league)![1]}
      />
    </Shell>
  );
}
