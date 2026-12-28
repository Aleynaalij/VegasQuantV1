import TeamBadge from "./team-badge";

/** An NBA team's mark: the original VQ emblem from the abbreviation stored on nba_games. */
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

