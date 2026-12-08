import Link from "next/link";

/** Existing destinations only; no scores, props, permissions or publishing logic here. */
export const burgundyDesks = {
  nfl: {
    name: "NFL",
    cue: "Matchups, film and research",
    links: [
      ["Matchups", "/matchups"],
      ["Published research", "/feed"],
    ],
  },
  nba: {
    name: "NBA",
    cue: "The slate, player markets and research",
    links: [
      ["Game board", "/nba/analysis#nba-slate"],
      ["Prop Finder", "/nba/props"],
      ["NBA research", "/nba-research"],
    ],
  },
  nhl: {
    name: "NHL",
    cue: "The slate, skater research and game rooms",
    links: [
      ["Game slate", "#sport-games"],
      ["Anytime scorers", "/nhl/scorers"],
      ["NHL research in The Zone", "/community?sport=nhl"],
    ],
  },
  ncaab: {
    name: "College hoops",
    cue: "Matchups and available game markets",
    links: [
      ["Game slate", "#sport-games"],
      ["College research in The Zone", "/community?sport=ncaab"],
    ],
  },
  soccer: {
    name: "Premier League",
    cue: "Fixtures and available regulation markets",
    links: [
      ["Fixtures", "#soccer-desk-title"],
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
