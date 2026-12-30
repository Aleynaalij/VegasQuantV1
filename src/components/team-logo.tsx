"use client";
import TeamBadge from "./team-badge";
import { nflTeamCode } from "@/lib/nfl-teams";
/**
 * NFL team mark: the original Vegas Quant emblem (team-badge), never a league or club logo
 * (Mike, Dec 29: emblems on every desk). Keeps the "team-logo" class the desk layouts size.
 */
export default function TeamLogo({
  team,
  size = 40,
}: {
  team: string;
  size?: number;
}) {
  return <TeamBadge name={team} abbr={nflTeamCode(team)} sport="nfl" size={size} className="team-logo" />;
}
