import TeamBadge from "./team-badge";
import { nflTeamCode } from "@/lib/nfl-teams";

/**
 * An NFL team's mark: the original VQ emblem keyed by the team's canonical code, never a
 * league or club logo (none are licensed).
 */
export default function TeamLogo({
  team,
  size = 40,
}: {
  team: string;
  size?: number;
}) {
  return (
    <TeamBadge
      name={team}
      abbr={nflTeamCode(team)?.toUpperCase() ?? null}
      sport="nfl"
      size={size}
      className="team-logo"
    />
  );
}

