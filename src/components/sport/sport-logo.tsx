"use client";
import type { Sport } from "@/lib/sports";
import TeamBadge from "../team-badge";
import { nflTeamCode } from "@/lib/nfl-teams";

/**
 * A team's mark on every desk: the original Vegas Quant emblem (team-badge). NFL by team name,
 * NBA and NHL by ESPN abbreviation, college and soccer by ESPN team ID. A team with no verified
 * identity gets the neutral VQ emblem with its letters. No league or club logo is loaded.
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
      abbr={sport === "nfl" ? nflTeamCode(team) ?? abbreviation : abbreviation}
      sport={sport}
      espnId={espnId}
      size={size}
      className="team-logo"
    />
  );
}
