import { parseSoccerSnapshot, soccerCompetitions } from "@/lib/soccer-snapshot";
import { soccerRecentForm, soccerTotalQuotes } from "@/lib/soccer-research";

export default function SoccerResearchPanel() {
  // This review input is server-only and requires an isolated candidate.
  const snapshot = process.env.VERCEL_ENV !== "production" &&
    process.env.SOCCER_REVIEW === "1"
    ? parseSoccerSnapshot(process.env.SOCCER_REVIEW_SNAPSHOT)
    : null;
  if (!snapshot?.matches.length) return null;

  return (
    <section aria-labelledby="soccer-research-title">
      <h2 id="soccer-research-title">Soccer research</h2>
      {snapshot.matches.map(match => (
        <details key={match.id}>
          <summary>{soccerCompetitions.find(([key]) => key === match.competition)?.[1]} · {match.away.name} at {match.home.name}</summary>
          <p><a href={match.source}>Match and research source</a></p>
          {[match.away, match.home].map(team => {
            const form = soccerRecentForm(team.results, match.kickoff);
            return (
              <div key={team.name}>
                <h3>{team.name}</h3>
                {form ? <p>
                  Last {form.sampleSize}: {form.lastFive.map(game => `${game.scored}–${game.conceded}`).join(", ")}.
                  {" "}Goals per match {form.goalsPerMatch.toFixed(2)} · conceded {form.goalsConcededPerMatch.toFixed(2)} · over 1.5 {Math.round(form.over15 * 100)}% · over 2.5 {Math.round(form.over25 * 100)}%.
                </p> : <p>Recent regulation results unavailable.</p>}
                {team.topScorer && <p>
                  Top scorer: {team.topScorer.name} · {team.topScorer.goals} goals in {team.topScorer.sampleSize} appearances.
                  {team.topScorer.shotsOnTarget !== null && ` Shots on target: ${team.topScorer.shotsOnTarget}.`}
                  {team.topScorer.photo && <> <a href={team.topScorer.photo.url}>Player photo</a> ({team.topScorer.photo.attribution})</>}
                </p>}
              </div>
            );
          })}
          {match.quotes.flatMap(quote =>
            soccerTotalQuotes(quote.market, quote.outcomes, quote.cardUnit).map(line => (
              <p key={JSON.stringify([quote.book, quote.observedAt, line.market, line.player, line.line])}>
                {line.player && `${line.player} · `}{line.label} {line.line} · Over {line.over} / Under {line.under} · {quote.book} · <time dateTime={quote.observedAt}>{quote.observedAt}</time>
              </p>
            )),
          )}
        </details>
      ))}
    </section>
  );
}
