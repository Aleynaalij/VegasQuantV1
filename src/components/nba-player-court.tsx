"use client";
// Shot chart, on/off, pace and line history sections for the player page. Recorded rows and stored
// quotes only; every section says what it is built from and hides when there is nothing recorded.
import { Fragment } from "react";
import {
  zoneOf,
  zoneSplits,
  type LinePoint,
  type OnOffSplit,
  type ShotRow,
  type TeamPace,
} from "@/lib/nba-court";

const signed = (n: number | null) =>
  n == null ? "—" : n > 0 ? `+${n}` : `${n}`;
const odds = (p: number | null) => (p == null ? "—" : p > 0 ? `+${p}` : `${p}`);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** Half court, hoop at the top: 50 feet across, 32 feet out from the hoop (ESPN feet). */
function Court({ shots }: { shots: ShotRow[] }) {
  const Y0 = -5.25,
    Y1 = 32;
  const yy = (y: number) => y - Y0;
  return (
    <svg
      className="pp-court"
      viewBox={`0 0 50 ${Y1 - Y0}`}
      role="img"
      aria-label={`Shot chart, ${shots.length} charted attempts`}
    >
      <g className="pp-court-lines">
        <rect x="0" y="0" width="50" height={Y1 - Y0} />
        <rect x="17" y="0" width="16" height={19} />
        <circle cx="25" cy={yy(13.75)} r="6" />
        <line x1="22" y1={yy(-1.25)} x2="28" y2={yy(-1.25)} />
        <circle cx="25" cy={yy(0)} r="0.75" />
        <path
          d={`M3 0 V${yy(8.95)} A23.75 23.75 0 0 0 47 ${yy(8.95)} V0`}
          fill="none"
        />
      </g>
      {shots.map((s, i) =>
        s.x == null || s.y == null ? null : (
          <circle
            key={i}
            className={s.made ? "pp-shot-made" : "pp-shot-miss"}
            cx={s.x}
            cy={Math.min(yy(s.y), Y1 - Y0 - 0.6)}
            r="0.6"
          />
        ),
      )}
    </svg>
  );
}

export function PlayerCourt({
  player,
  team,
  opponent,
  shots,
  onoff,
  pace,
  history,
  historyLabel,
}: {
  player: string;
  team: string;
  opponent: string;
  /** Null while loading. */
  shots: ShotRow[] | null;
  onoff: OnOffSplit | null;
  pace: TeamPace[] | null;
  history: LinePoint[];
  historyLabel: string | null;
}) {
  const charted = (shots || []).filter((s) => zoneOf(s) != null);
  const zones = zoneSplits(shots || []);
  const mine = pace?.find((t) => t.team === team) || null;
  const theirs = pace?.find((t) => t.team === opponent) || null;
  const league = pace?.length
    ? Math.round((pace.reduce((a, t) => a + t.pace, 0) / pace.length) * 10) / 10
    : null;
  const lines = history.map((h) => h.line);
  const lo = Math.min(...lines),
    hi = Math.max(...lines);
  return (
    <>
      {history.length > 1 && (
        <section className="pp-card">
          <h2>Line history{historyLabel ? `: ${historyLabel}` : ""}</h2>
          <svg
            className="pp-spark"
            viewBox="0 0 100 30"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Line moved from ${history[0].line} to ${history[history.length - 1].line}`}
          >
            <polyline
              points={history
                .map(
                  (h, i) =>
                    `${(i / (history.length - 1)) * 100},${hi === lo ? 15 : 27 - ((h.line - lo) / (hi - lo)) * 24}`,
                )
                .join(" ")}
            />
          </svg>
          <ul className="pp-history">
            {history
              .slice(-6)
              .reverse()
              .map((h) => (
                <li key={h.at}>
                  <span>{when(h.at)}</span>
                  <b>{h.line}</b>
                  <span>
                    O {odds(h.over)} / U {odds(h.under)}
                  </span>
                </li>
              ))}
          </ul>
          <p className="pp-fine">
            Every stored quote change for tonight, oldest to newest. Quotes are
            kept from when we started collecting; there is no archive of older
            seasons&apos; closing lines yet.
          </p>
        </section>
      )}

      <section className="pp-card">
        <h2>Shot chart</h2>
        {shots == null ? (
          <p>Loading his shots…</p>
        ) : !charted.length ? (
          <p>No charted shots recorded for {player} yet.</p>
        ) : (
          <div className="pp-courtwrap">
            <Court shots={charted} />
            <div className="pp-zones">
              <span />
              <b>FG</b>
              <b>Share</b>
              {zones.map((z) => (
                <Fragment key={z.key}>
                  <span>{z.label}</span>
                  <b>{z.att ? `${z.made}/${z.att} · ${z.pct}%` : "—"}</b>
                  <b>{z.share}%</b>
                </Fragment>
              ))}
            </div>
          </div>
        )}
        <p className="pp-fine">
          Every field goal attempt this season from ESPN play-by-play, kept only
          when his makes and attempts match the box score. Filled dots are
          makes.
        </p>
      </section>

      {onoff && onoff.games > 0 && (
        <section className="pp-card">
          <h2>On and off the floor</h2>
          <div className="pp-onoff">
            <div>
              <small>He&apos;s on</small>
              <strong
                className={(onoff.on.net ?? 0) >= 0 ? "pp-up" : "pp-down"}
              >
                {signed(onoff.on.net)}
              </strong>
              <span>{onoff.on.minutes} min</span>
            </div>
            <div>
              <small>He&apos;s off</small>
              <strong
                className={(onoff.off.net ?? 0) >= 0 ? "pp-up" : "pp-down"}
              >
                {signed(onoff.off.net)}
              </strong>
              <span>{onoff.off.minutes} min</span>
            </div>
          </div>
          <p className="pp-fine">
            His team&apos;s scoring margin per 48 minutes, over {onoff.games}{" "}
            game{onoff.games === 1 ? "" : "s"}, rebuilt from substitutions and
            kept only when every player&apos;s minutes match the box score.
            Context, not cause: who he shares the floor with matters.
          </p>
        </section>
      )}

      {(mine || theirs) && (
        <section className="pp-card">
          <h2>Pace</h2>
          <div className="pp-onoff">
            {[mine, theirs].map((t) =>
              t ? (
                <div key={t.team}>
                  <small>{t.team}</small>
                  <strong>{t.pace}</strong>
                  <span>
                    #{t.rank} of {pace!.length} · {t.games} games
                  </span>
                </div>
              ) : null,
            )}
          </div>
          <p className="pp-fine">
            Possessions per 48 minutes (field goal attempts + 0.44 × free throw
            attempts − offensive rebounds + turnovers, both teams averaged)
            {league != null ? `; league average ${league}` : ""}. Faster games
            mean more chances for counting stats.
          </p>
        </section>
      )}
    </>
  );
}
