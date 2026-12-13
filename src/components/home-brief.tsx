import Link from "next/link";
import type { Game } from "@/lib/domain";
import TeamLogo from "./team-logo";
import { homeGamePath } from "@/lib/journey";
import styles from "./contract-intel/nfl-incentives.module.css";

export default function HomeBrief({ games }: { games: Game[] }) {
  const now = Date.now();
  const next = games
    .filter(
      (g) =>
        Date.parse(g.kickoff) > now &&
        Date.parse(g.kickoff) <= now + 7 * 86400000,
    )
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))[0];
  if (!next) return null;
  return (
    <section className={`home-brief ${styles.kick}`} aria-label="Next kickoff">
      <small>
        Next kickoff ·{" "}
        {new Date(next.kickoff).toLocaleString("en-US", {
          timeZone: "America/New_York",
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
        })}{" "}
        ET
      </small>
      <Link
        href={"/matchups/" + next.slug}
        aria-label={
          "Game research: " + next.away_team + " at " + next.home_team
        }
      >
        <TeamLogo team={next.away_team} size={22} />
        {next.away_team.split(" ").at(-1)} @ {next.home_team.split(" ").at(-1)}
        <TeamLogo team={next.home_team} size={22} />
      </Link>
      <Link href={homeGamePath(next.slug)}>Props →</Link>
    </section>
  );
}
