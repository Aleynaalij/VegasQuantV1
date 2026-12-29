"use client";
import { useMemo, useState } from "react";
import { Shell } from "@/components/ui";
import { Home3View, type Edges } from "./home3";
import { board, type BoardRow } from "@/lib/home3";
import type { PropRow } from "@/lib/nba-props";
import type { TonightGame } from "@/lib/vq-tonight";
import type { LiveGame } from "@/lib/live-scores";

// Synthetic fixtures for design review (/design-preview/home). Not real projections.
const NOW = Date.now();
const tip = (h: number) => new Date(NOW + h * 3600000).toISOString();
function prop(
  id: string,
  player: string,
  team: string,
  opp: string,
  line: number,
  gap: number,
  hits: number,
  streak = 0,
  market: "player_points" | "player_rebounds" = "player_points",
): PropRow {
  const games = Array.from({ length: 10 }, (_, i) => ({ over: i < hits }));
  return {
    key: `${id}|${market}`,
    stale: false,
    projGap: gap,
    fair: 50,
    streak,
    estimate: { projection: Math.round((line + gap) * 10) / 10 } as never,
    trend: { player, line, market, over: -112, under: -108 } as never,
    player: { athlete_id: id, team } as never,
    home: true,
    opponent: opp,
    defense: "",
    minutes: 33,
    matchup: null,
    move: null,
    splits: [],
    lateNews: [],
    availability: null,
    game: {
      id: `g-${id}`,
      tipoff: tip(1.5),
      home_abbreviation: team,
      away_abbreviation: opp,
      away_team: "",
      home_team: "",
    },
    games: games as never,
    l5: null,
    l10: { hits, n: 10, pct: hits * 10 },
    season: null,
    bestOver: { book: "FanDuel", price: -105 } as never,
    bestUnder: null,
    books: [],
  } as PropRow;
}
export const ROWS: PropRow[] = [
  prop("4066261", "Bam Adebayo", "MIA", "WSH", 18.5, 2.6, 6, 3),
  prop("3934672", "Jalen Brunson", "NYK", "BOS", 26.5, 3.1, 7, 4),
  prop("4594268", "Anthony Edwards", "MIN", "DAL", 27.5, 2.2, 6),
  prop(
    "3112335",
    "Nikola Jokic",
    "DEN",
    "PHX",
    12.5,
    1.8,
    7,
    5,
    "player_rebounds",
  ),
  prop("4065648", "Jayson Tatum", "BOS", "NYK", 26.5, -2.4, 3, -3),
  prop("4396993", "Tyrese Haliburton", "IND", "CHI", 19.5, 1.4, 5),
];
const game = (
  sport: TonightGame["sport"],
  id: string,
  away: string,
  home: string,
  h: number,
): TonightGame => ({
  sport,
  id,
  away,
  home,
  start: tip(h),
  tbd: false,
  status: "STATUS_SCHEDULED",
  href: `/${sport}`,
});
const SCHEDULE: TonightGame[] = [
  game("nba", "1", "Wizards", "Heat", 1.5),
  game("nba", "2", "Celtics", "Knicks", 2),
  game("nba", "3", "Mavericks", "Timberwolves", 2.5),
  game("nhl", "4", "Bruins", "Rangers", -1),
  game("ncaab", "5", "Princeton", "Vermont", -0.5),
  game("nfl", "6", "Seahawks", "Broncos", 24),
  game("nba", "7", "Suns", "Nuggets", 3),
  // Long names on purpose: rows must truncate, never push the price or overflow.
  game("ncaab", "8", "Western Illinois Leathernecks", "Indiana Hoosiers", 1),
];
const team = (name: string, abbreviation: string, score: number) => ({
  name,
  abbreviation,
  score,
});
const LIVE = {
  nhl: [
    {
      id: "4",
      start: tip(-1),
      state: "in",
      detail: "2nd 8:41",
      away: team("Bruins", "BOS", 2),
      home: team("Rangers", "NYR", 1),
    },
  ],
  ncaab: [
    {
      id: "5",
      start: tip(-0.5),
      state: "in",
      detail: "1st 6:12",
      away: team("Princeton", "PRIN", 18),
      home: team("Vermont", "UVM", 21),
    },
  ],
} as unknown as Partial<Record<string, LiveGame[]>>;

export default function DesignHome({
  burgundyPreview = false,
  initialPlaylist = false,
}: {
  burgundyPreview?: boolean;
  initialPlaylist?: boolean;
}) {
  const [phase, setPhase] = useState<"pregame" | "live" | "final">("live");
  // Podcast hero states: no clip (the default until a real one is bound) or a synthetic test clip.
  // The synthetic media is served only by the UI smoke; elsewhere it fails to load and hides.
  const [clipOn, setClipOn] = useState<boolean | "replacement" | "cobrand" | "playlist">(initialPlaylist ? "playlist" : false);
  const rows: BoardRow[] = useMemo(() => {
    if (!burgundyPreview || phase === "live")
      return board(SCHEDULE, LIVE as never);
    if (phase === "pregame") return board(SCHEDULE, {});
    const matchup = SCHEDULE.find((game) => game.id === "4");
    const result = LIVE.nhl?.[0];
    return matchup && result
      ? board([matchup], {
          nhl: [{ ...result, state: "post", detail: "Final" }],
        })
      : [];
  }, [phase, burgundyPreview]);
  const edges: Edges = {
    state: "ready",
    member: true,
    rows: burgundyPreview && phase === "final" ? [] : ROWS,
    now: NOW,
  };
  return (
    <Shell active="lobby">
      {burgundyPreview && (
        <section
          className="burgundy-home-fixture"
          aria-label="Local Home fixture controls"
        >
          <p>Local design fixture · example games and projections only</p>
          <div role="group" aria-label="Fictional slate phase">
            {(["pregame", "live", "final"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={phase === value}
                onClick={() => setPhase(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Podcast clip">
            {([false, true, "replacement", "cobrand", "playlist"] as const).map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={clipOn === value}
                onClick={() => setClipOn(value)}
              >
                {value === "playlist" ? "playlist fixture" : value === "cobrand" ? "co-brand fixture" : value === "replacement" ? "replacement fixture" : value ? "synthetic clip" : "no clip"}
              </button>
            ))}
          </div>
        </section>
      )}
      <Home3View
        burgundyPreview={burgundyPreview}
        scoreTimes={{ nhl: NOW, ncaab: NOW }}
        now={NOW}
        dayLabel="Thu, Dec 3"
        clips={clipOn === "playlist" ? [
          { src:"/design-preview/fixtures/podcast-synthetic.webm", captionsSrc:"/design-preview/fixtures/podcast-synthetic.vtt", durationSec:8, title:"Hazie Thoughts × High Codes · NBA", show:"High Codes", creatorName:"Hazie Thoughts", burnedInCaptions:true, episodeHref:"https://www.youtube.com/@HazieThoughts", episodeLinkLabel:"More from Hazie Thoughts" },
          { src:"/design-preview/fixtures/podcast-playlist-second.webm", durationSec:4, title:"Hazie Thoughts × High Codes · NFL", show:"High Codes", creatorName:"Hazie Thoughts", burnedInCaptions:true, episodeHref:"https://www.youtube.com/@HazieThoughts", episodeLinkLabel:"More from Hazie Thoughts" },
        ] : undefined}
        clip={
          clipOn && clipOn !== "playlist"
            ? {
                src: clipOn === "replacement" ? "/design-preview/fixtures/podcast-replacement.webm" : "/design-preview/fixtures/podcast-synthetic.webm",
                captionsSrc: "/design-preview/fixtures/podcast-synthetic.vtt",
                durationSec: 8,
                title: clipOn === "cobrand" ? "Hazie Thoughts × High Codes · NBA" : "Synthetic test clip · not a real episode",
                show: clipOn === "cobrand" ? "High Codes" : "Synthetic Show",
                ...(clipOn === "cobrand" ? { creatorName:"Hazie Thoughts", burnedInCaptions:true, episodeLinkLabel:"More from Hazie Thoughts" } : {}),
                episodeHref: clipOn === "cobrand" ? "https://www.youtube.com/@HazieThoughts" : "#synthetic-episode",
              }
            : null
        }
        name="MikeQ"
        rows={rows}
        edges={edges}
        loading={[]}
        failed={[]}
        zoneHref="/community"
        dealer={
          <p className="h3-quiet">
            The Dealer&rsquo;s latest research appears here.
          </p>
        }
      />
    </Shell>
  );
}
