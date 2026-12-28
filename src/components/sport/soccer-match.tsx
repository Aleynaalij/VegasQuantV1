import TeamBadge from "@/components/team-badge";
import Link from "next/link";
import { competitions } from "@/lib/soccer-competitions";
import type { MatchEvent, SoccerMatchPage } from "@/lib/soccer-match";
import "./soccer-match.css";

const kickoff = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const meetingDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const checked = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const eventLabel: Record<MatchEvent["kind"], string> = {
  goal: "Goal",
  penalty: "Penalty goal",
  "own-goal": "Own goal",
  "red-card": "Red card",
  "yellow-card": "Yellow card",
};

/** The soccer match page: a reported scoreline, goals and cards in order, and team stats. */
export default function SoccerMatch({
  match,
  leagueName,
}: {
  match: SoccerMatchPage | null;
  leagueName: string;
}) {
  const back = (league: string) =>
    league === "eng.1" ? "/soccer" : `/soccer?league=${league}`;
  if (!match)
    return (
      <section className="soccer-match-page" data-state="unavailable">
        <Link prefetch={false} href="/soccer" className="soccer-match-back">
          ← Soccer
        </Link>
        <h1>{leagueName}</h1>
        <p role="status">
          This match couldn’t be loaded from ESPN right now. Try again in a few
          minutes.
        </p>
      </section>
    );
  const { home, away } = match;
  const score = home.score !== null && away.score !== null;
  return (
    <article className="soccer-match-page" data-state={match.state}>
      <Link
        prefetch={false}
        href={back(match.league)}
        className="soccer-match-back"
      >
        ← {competitions.find(([id]) => id === match.league)?.[1] ?? leagueName}
      </Link>
      <header className="soccer-match-head">
        <p className="soccer-match-status">
          {match.state === "live" ? (
            <span className="soccer-match-live">Live</span>
          ) : null}
          {match.status}
        </p>
        <h1>
          <span className="soccer-match-side">
            <TeamBadge name={home.name} abbr={home.abbreviation} sport="soccer" espnId={home.espnId} size={40} />
            <span>{home.name}</span>
            <small>Home</small>
          </span>
          <b aria-label={score ? "Score" : "Kickoff"}>
            {score ? `${home.score}–${away.score}` : "v"}
          </b>
          <span className="soccer-match-side">
            <TeamBadge name={away.name} abbr={away.abbreviation} sport="soccer" espnId={away.espnId} size={40} />
            <span>{away.name}</span>
            <small>Away</small>
          </span>
        </h1>
        <p className="desk-fine">
          {match.kickoff
            ? `${kickoff.format(new Date(match.kickoff))} ET`
            : null}
          {match.venue ? ` · ${match.venue}` : null}
        </p>
      </header>
      <section
        aria-labelledby="soccer-match-history"
        className="soccer-match-history"
      >
        <h2 id="soccer-match-history">Head-to-head</h2>
        {match.meetings.length ? (
          <>
            <p className="desk-fine">
              Most recent completed meetings reported by ESPN. Home team shown
              first.
            </p>
            <ul>
              {match.meetings.map((meeting) => (
                <li key={meeting.event}>
                  <small>
                    <time dateTime={meeting.kickoff}>
                      {meetingDate.format(new Date(meeting.kickoff))}
                    </time>
                    {meeting.competition ? ` · ${meeting.competition}` : null}
                    {meeting.finish ? ` · ${meeting.finish}` : null}
                  </small>
                  <div>
                    <span>{meeting.home.name}</span>
                    <strong>
                      {meeting.home.score}–{meeting.away.score}
                    </strong>
                    <span>{meeting.away.name}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="desk-fine">
            Previous meetings aren’t available from ESPN for this fixture.
          </p>
        )}
      </section>
      {match.events.length ? (
        <section aria-label="Goals and cards" className="soccer-match-events">
          <h2>Goals and cards</h2>
          <ol>
            {match.events.map((e, i) => (
              <li key={i} data-kind={e.kind} data-side={e.side ?? undefined}>
                <time>{e.minute}</time>
                <span>
                  <b>{eventLabel[e.kind]}</b>
                  {e.player ? ` · ${e.player}` : null}
                  {e.assist ? <small> (assist {e.assist})</small> : null}
                </span>
                <small>
                  {e.side
                    ? match[e.side].abbreviation || match[e.side].name
                    : ""}
                </small>
              </li>
            ))}
          </ol>
        </section>
      ) : match.state !== "upcoming" ? (
        <p className="soccer-none">No goals or cards reported.</p>
      ) : null}
      {match.stats.length ? (
        <section aria-label="Team stats" className="soccer-match-stats">
          <h2>Team stats</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">{home.abbreviation || home.name}</th>
                <th scope="col" aria-label="Stat" />
                <th scope="col">{away.abbreviation || away.name}</th>
              </tr>
            </thead>
            <tbody>
              {match.stats.map((s) => (
                <tr key={s.label}>
                  <td>{s.home}</td>
                  <th scope="row">{s.label}</th>
                  <td>{s.away}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <p className="desk-fine">
        ESPN · checked {checked.format(new Date(match.retrieved_at))} ET ·
        Reported events and stats only
      </p>
    </article>
  );
}
