"use client";
import TeamBadge from "./team-badge";
/** NBA team mark: the original Vegas Quant emblem from the ESPN abbreviation stored on nba_games. */
export default function NbaTeamLogo({
  team,
  abbreviation,
  size = 40,
}: {
  team: string;
  abbreviation: string | null;
  size?: number;
}) {
  return <TeamBadge name={team} abbr={abbreviation} sport="nba" size={size} className="team-logo" />;
}
