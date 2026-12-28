import type { Sport } from "@/lib/sports";
import TeamBadge from "../team-badge";

/**
 * A team's mark on any desk: the original VQ emblem. Keyed by the provider's stable team ID
 * when the caller has one (college teams), else the abbreviation, else the name; unknown and
 * TBD teams get the neutral VQ emblem. No league or club logos are fetched.
 */
export default function SportLogo({
  sport,
  team,
  abbreviation = null,
  espnId = null,
  size = 40,
}: {
  sport: Sport;
  team: string;
  abbreviation?: string | null;
  espnId?: string | number | null;
  size?: number;
}) {
  return (
    <TeamBadge
      name={team}
      abbr={abbreviation}
      sport={sport}
      espnId={espnId}
      size={size}
      className="team-logo"
    />
  );
}

