import Link from "next/link";

/** Existing destinations only; no scores, props, permissions or publishing logic here. */
export const burgundyDesks = {
  nfl: {
    name: "NFL",
    cue: "See the schedule and read game breakdowns.",
    links: [
      ["NFL matchups", "/matchups"],
      ["Read research", "/feed"],
    ],
  },
  nba: {
    name: "NBA",
    cue: "Find tonight’s games, player props, and research.",
    links: [
      ["NBA games", "/nba/analysis#nba-slate"],
      ["Prop Finder", "/nba/props"],
      ["NBA research", "/nba-research"],
    ],
  },
  nhl: {
    name: "NHL",
    cue: "Find hockey games, goal scorers, and research.",
    links: [
      ["NHL games", "#sport-games"],
      ["Anytime scorers", "/nhl?tab=scorers"],
      ["NHL research", "/community?sport=nhl"],
    ],
  },
  ncaab: {
    name: "College hoops",
    cue: "See men’s college basketball games, spreads, and moneylines.",
    links: [
      ["College games", "#sport-games"],
      ["College research", "/community?sport=ncaab"],
    ],
  },
  soccer: {
    name: "Premier League",
    cue: "See upcoming matches and available lines.",
    links: [
      ["Upcoming matches", "#soccer-desk-title"],
      ["The Zone", "/community"],
    ],
  },
} as const;

export default function BurgundyDeskIndex({
  desk,
}: {
  desk: keyof typeof burgundyDesks;
}) {
  const content = burgundyDesks[desk];
  return (
    <nav
      className="burgundy-desk-index"
      data-desk={desk}
      aria-label={`${content.name} desk shortcuts`}
    >
      <div className="burgundy-desk-index-copy">
        <span className="burgundy-desk-label">{content.name} desk</span>
        <p>{content.cue}</p>
      </div>
      <ul>
        {content.links.map(([label, href]) => (
          <li key={href}>
            <Link href={href}>{label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
