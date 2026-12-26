import type { LiveSummary } from "@/lib/live-game";

type ScoreboardProps = {
  summary: LiveSummary;
  delayed: boolean;
  fallbackNames: { away: string; home: string };
};

/** Uses only the existing Game Hub summary; a retained score never masquerades as live. */
export function MatchupScoreboard({
  summary,
  delayed,
  fallbackNames,
}: ScoreboardProps) {
  if (summary.state === "pre") return null;
  const final = summary.state === "post";
  const play = summary.plays[0];
  const stateLabel = final
    ? "Final"
    : delayed
      ? "Feed delayed"
      : summary.halftime
        ? "Halftime"
        : "Live";
  const timeLabel =
    summary.detail.trim() ||
    (!final && !summary.halftime && summary.clock ? summary.clock : "");

  return (
    <section
      className="gh-room-scoreboard"
      aria-label="Game score and latest play"
      data-state={final ? "post" : delayed ? "delayed" : summary.state}
    >
      <div className="gh-room-scoreboard-head">
        <span className="gh-room-scoreboard-state">{stateLabel}</span>
        {timeLabel && timeLabel.toLowerCase() !== stateLabel.toLowerCase() ? (
          <span>{timeLabel}</span>
        ) : null}
      </div>
      <div className="gh-room-scoreboard-teams">
        {(
          [
            ["away", summary.away],
            ["home", summary.home],
          ] as const
        ).map(([side, team]) => (
          <div key={side}>
            <span className="gh-room-scoreboard-side">{side}</span>
            <strong>
              {team.name || team.abbreviation || fallbackNames[side]}
            </strong>
            <span className="gh-room-scoreboard-points">
              {team.score ?? <span aria-label="Score unavailable">—</span>}
            </span>
          </div>
        ))}
      </div>
      {delayed && (
        <p className="gh-room-scoreboard-note">
          {final
            ? "Final retained · stats delayed."
            : "Showing the last available update."}
        </p>
      )}
      {play ? (
        <div className="gh-room-scoreboard-play">
          <span>
            {final ? "Last recorded play" : "Latest play"}
            {play.clock ? ` · ${play.clock}` : ""}
          </span>
          <p>{play.text}</p>
        </div>
      ) : !final ? (
        <p className="gh-room-scoreboard-note">
          Play-by-play is not available yet.
        </p>
      ) : null}
    </section>
  );
}
