"use client";
// League matchday (Mike's Dec 13 Soccer desk mockups; every competition since Dec 19): pick a match from the strip, then
// its VQ forecast, confirmed lineups, form and every book's result price, beside one prop finder
// across the matchday. Real data only: VQ's match model, ESPN lineups and results, book prices.
// There is no player model for soccer, so player cards show prices and the chance a price
// implies, never a projection or an edge.
import { gameStartLabel } from "@/components/game-start-label";
import MembersOnly from "../members-only";
import { legClosed } from "@/lib/lay-slip";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import type { QuoteRow } from "@/lib/best-price";
import type { LiveGame } from "@/lib/live-scores";
import type { Report as EplReport } from "@/lib/epl-research";
import type { SportGame } from "@/lib/sport-contract";
import type { PropState } from "@/lib/use-soccer-feed";
import {
  bookComparison,
  defaultMatch,
  fairOdds,
  featuredMatches,
  type Featured,
  matchProps,
  type PropRow,
  type SoccerMatch,
} from "@/lib/soccer-desk";
import {
  clubColor,
  soccerCards,
  verifiedSoccerClubId,
  type SoccerCard,
} from "@/lib/soccer-player-cards";
import { useSoccerLineups } from "@/lib/use-soccer-lineups";
import {
  History,
  PlayerHistory,
  useCompetitionPlayerLog,
  usePlayerLog,
} from "./epl-player-form";
import type { Competition } from "@/lib/soccer-competitions";
import type { CompetitionReportState } from "@/lib/use-competition-report";
import type { SoccerMatchPage } from "@/lib/soccer-match";
import { RecordRows } from "./epl-report";
import CompetitionPlayerResearch from "./competition-player-research";
import { rows as xiRows, type LineupSide } from "@/lib/soccer-lineups";
import { PlayerAvatar } from "./soccer-player-rail";
import { LaySlipDock, useLaySlip, type LaySlipApi } from "../lay-slip";
import { SLIP_MAX, slipFull, hasLeg } from "@/lib/lay-slip";
import { showSoccerSlip, soccerSlipLeg } from "@/lib/soccer-slip";
import "./soccer-matchday.css";
import TeamBadge from "../team-badge";

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const pct1 = (p: number) => `${(100 * p).toFixed(1)}%`;
const pct0 = (p: number) => `${Math.round(100 * p)}%`;
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const dayClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const abbr = (t: SportGame["home"]) => t.abbreviation || t.short_name || t.name;
const SHOWN = 4;

function Crest({
  team,
  size = 36,
}: {
  team: SportGame["home"];
  size?: number;
}) {
  // The club's original Vegas Quant emblem by ESPN team ID; never the club's own crest.
  const espnId = verifiedSoccerClubId(team);
  return (
    <span
      className="sd-crest"
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <TeamBadge name={team.name} abbr={abbr(team)} sport="soccer" espnId={espnId} size={size} />
    </span>
  );
}

type Model = NonNullable<EplReport["model"]>;
/** The Premier League report, or a competition's (goals markets null while under review). */
export type Report = Pick<EplReport, "id" | "home" | "away" | "meetings"> & {
  through: string | null;
  reason?: string | null;
  missing?: number;
  match?: SoccerMatchPage | null;
  model:
    | (Omit<Model, "btts" | "over" | "over15"> & {
        btts: number | null;
        over: number | null;
        over15: number | null;
      })
    | null;
};

export type MatchdayProps = {
  matches: SoccerMatch[];
  reports: Report[];
  /** Player prop quotes (sports_book_quotes). */
  quotes: QuoteRow[];
  /** Match-result quotes from every book, FanDuel's snapshot included. */
  lines: QuoteRow[];
  access: boolean;
  propState: PropState;
  now: number;
  /** The Live now board's ESPN scores (every 30 seconds), so the matchday never disagrees with it. */
  scores?: LiveGame[] | null;
  /** The competition (default Premier League): its name and where lineups are read. */
  league?: Competition;
  leagueName?: string;
  /** Told which match is on screen, so a competition can load that match's report. */
  onShow?: (game: SportGame) => void;
  /** Explicit match research authorization/read state, separate from market coverage. */
  reportState?: CompetitionReportState;
  missingDays?: number;
};

const scoreLine = (l: LiveGame) =>
  l.home.score != null && l.away.score != null
    ? `${l.home.score}–${l.away.score}`
    : null;

export default function SoccerMatchday(props: MatchdayProps) {
  const { matches, reports, access, now } = props;
  // The lay slip is shared with the other desks (same device, same account).
  const slip = useLaySlip();
  const choices = featuredMatches(matches, props.scores);
  const [picked, setPicked] = useState<string | null>(null);
  const m = choices.find((c) => c.game.id === picked) ?? defaultMatch(choices);
  const { onShow } = props;
  const shown = m?.game;
  useEffect(() => {
    if (shown) onShow?.(shown);
  }, [shown, onShow]);
  if (!m)
    return (
      <p className="sd-empty" role="status">
        {props.missingDays ? "No verified upcoming matches on file. Schedule coverage is incomplete." :
          <>No {props.leagueName ?? "Premier League"} matches coming up in the next{" "}
          {props.league && props.league !== "eng.1" ? "week" : "ten days"}.</>}
      </p>
    );
  // A report is usable only for the current authorized request. Never restore an old
  // report merely because the sportsbook reader has access.
  const report = props.reportState === undefined || props.reportState === "ready"
    ? reports.find((r) => r.id === m.game.id) : undefined;
  const researchAccess = props.reportState === "locked" ? false : access || !!report;
  return (
    <div className="sd-matchday" data-competition={props.league ?? "eng.1"} data-fixture-event={m.game.provider_id}>
      <MatchStrip choices={choices} active={m.game.id} onPick={setPicked} />
      {/* Desktop stacks each column on its own; phones flatten them (display: contents) into
          one list: forecast, lineups, props, form, books. */}
      <div className="sd-grid">
        <div className="sd-col sd-col-left">
          <Forecast m={m} report={report} access={access} researchAccess={researchAccess} reportState={props.reportState} />
          <Form game={m.game} report={report} access={researchAccess} reportState={props.reportState} />
          {props.league && props.league !== "eng.1" && researchAccess ? (
            <Panel area="players" title={<>Player form · research only</>}>
              <CompetitionPlayerResearch key={`${props.league}:${m.game.provider_id}:${m.game.start_time}`} game={m.game} league={props.league} />
            </Panel>
          ) : null}
          {report?.match && report.match.state !== "upcoming" ? <MatchContext match={report.match} /> : null}
        </div>
        <div className="sd-col sd-col-mid">
          <PropFinder {...props} slip={slip} />
        </div>
        <div className="sd-col sd-col-right">
          <Lineups game={m.game} now={now} league={props.league} />
          <Books m={m} lines={props.lines} access={access} now={now} propState={props.propState} />
        </div>
      </div>
      {showSoccerSlip(access, slip.legs, now) ? <LaySlipDock slip={slip} /> : null}
    </div>
  );
}

function MatchStrip({
  choices,
  active,
  onPick,
}: {
  choices: Featured[];
  active: string;
  onPick: (id: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const nudge = (dir: 1 | -1) =>
    rail.current?.scrollBy({
      left: dir * rail.current.clientWidth * 0.8,
      behavior: "smooth",
    });
  return (
    <div className="sd-strip">
      <button
        type="button"
        className="sd-strip-arrow"
        aria-label="Earlier matches"
        onClick={() => nudge(-1)}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <div
        className="sd-strip-rail g-rail"
        ref={rail}
        role="group"
        aria-label="Choose a match"
      >
        {choices.map(({ game, state, live }) => (
          <button
            key={game.id}
            type="button"
            className="sd-fixture"
            aria-pressed={game.id === active}
            onClick={() => onPick(game.id)}
          >
            <Crest team={game.home} size={22} />
            <b>{game.home.short_name || game.home.name}</b>
            <Crest team={game.away} size={22} />
            <b>{game.away.short_name || game.away.name}</b>
            {state === "live" ? (
              <>
                {live && scoreLine(live) ? (
                  <small>
                    · <b className="sd-strip-score">{scoreLine(live)}</b>
                    {live.detail ? ` ${live.detail}` : ""}
                  </small>
                ) : null}
                <span className="sd-live">Live</span>
              </>
            ) : (
              <small>· <span className="game-phase">{gameStartLabel(game.start_time, true)}</span></small>
            )}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="sd-strip-arrow"
        aria-label="Later matches"
        onClick={() => nudge(1)}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function Panel({
  area,
  title,
  children,
  tone,
}: {
  area: string;
  title: React.ReactNode;
  children: React.ReactNode;
  tone?: "gold";
}) {
  const id = `sd-${area}-title`;
  return (
    <section
      className={`sd-panel sd-${area}`}
      data-tone={tone}
      aria-labelledby={id}
    >
      <h2 id={id} className="sd-panel-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Locked({ what }: { what: string }) {
  return (
    <MembersOnly title={`Members see ${what}`} compact />
  );
}

function ResearchStatus({ state, access, what }: { state?: CompetitionReportState; access: boolean; what: string }) {
  if (state === "loading" || state === "idle") return <p className="sd-fine" role="status">Loading match research…</p>;
  if (state === "error") return <p className="sd-fine" role="status">Match research unavailable. It will retry automatically.</p>;
  if (!access || state === "locked") return <Locked what={what} />;
  return <p className="sd-fine" role="status">No verified match research on file yet.</p>;
}

function Forecast({
  m,
  report,
  access,
  researchAccess,
  reportState,
}: {
  m: Featured;
  report?: Report;
  access: boolean;
  researchAccess: boolean;
  reportState?: CompetitionReportState;
}) {
  const { game } = m;
  if (m.state === "live") return <InPlay m={m} />;
  const model = researchAccess ? report?.model ?? null : null;
  // VQ's model first; without one, the books' no-vig consensus, labelled as such.
  const chances = model
    ? {
        home: model.p[0],
        draw: model.p[1],
        away: model.p[2],
        source: "VQ forecast",
      }
    : access && m.result
      ? { ...m.result.fair, source: "Sportsbook consensus (no vig)" }
      : null;
  const home = clubColor(game.home.provider_id);
  const away = clubColor(game.away.provider_id);
  const fair = typeof model?.btts === "number" ? fairOdds(model.btts) : null;
  const held = model
    ? [model.btts, model.over15, model.over].some((v) => v === null)
    : false;
  return (
    <Panel
      area="fore"
      title={
        <>
          {model
            ? "VQ forecast"
            : chances
              ? "Sportsbook consensus"
              : "Match outlook"}{" "}
          · {abbr(game.home)} v{" "}
          {abbr(game.away)}
        </>
      }
    >
      <div
        className="sd-matchup"
        style={
          {
            "--home": home ?? "#5a2a3a",
            "--away": away ?? "#1f3150",
          } as CSSProperties
        }
      >
        <div className="sd-side">
          <Crest team={game.home} size={64} />
          <b>{game.home.name}</b>
        </div>
        <div className="sd-vs">
          <b>VS</b>
          <small>
            <span className="game-phase">{gameStartLabel(game.start_time, true)}</span>
            {game.venue ? ` · ${game.venue}` : ""}
          </small>
        </div>
        <div className="sd-side">
          <Crest team={game.away} size={64} />
          <b>{game.away.name}</b>
        </div>
      </div>
      {chances ? (
        <>
          <div className="sd-chances" aria-label={chances.source}>
            <span className="sd-c-home">
              <small>{game.home.short_name || game.home.name}</small>
              <b>{pct1(chances.home)}</b>
            </span>
            <span className="sd-c-draw">
              <small>Draw</small>
              <b>{pct1(chances.draw)}</b>
            </span>
            <span className="sd-c-away">
              <small>{game.away.short_name || game.away.name}</small>
              <b>{pct1(chances.away)}</b>
            </span>
          </div>
          <div className="sd-bar" aria-hidden="true">
            <i style={{ flexGrow: chances.home }} />
            <i style={{ flexGrow: chances.draw }} />
            <i style={{ flexGrow: chances.away }} />
          </div>
          {model ? (
            <>
              <div className="sd-proj">
                <small>Projected goals · model average</small>
                <dl aria-label="Projected goals by team">
                  <div>
                    <dt>{game.home.short_name || game.home.name}</dt>
                    <dd><b>{model.h.toFixed(2)}</b></dd>
                  </div>
                  <div>
                    <dt>{game.away.short_name || game.away.name}</dt>
                    <dd><b>{model.a.toFixed(2)}</b></dd>
                  </div>
                </dl>
                <p className="sd-fine">Average goals, not an exact score.</p>
              </div>
              <dl className="sd-tiles">
                {typeof model.btts === "number" ? (
                  <div>
                    <dt>Both teams to score</dt>
                    <dd>
                      {pct1(model.btts)}
                      {fair !== null ? (
                        <small> (Model fair: {signed(fair)})</small>
                      ) : null}
                    </dd>
                  </div>
                ) : null}
                {typeof model.over15 === "number" &&
                Number.isFinite(model.over15) ? (
                  <div>
                    <dt>Over 1.5 goals</dt>
                    <dd>{pct1(model.over15)}</dd>
                  </div>
                ) : null}
                {typeof model.over === "number" ? (
                  <div>
                    <dt>Over 2.5 goals</dt>
                    <dd>{pct1(model.over)}</dd>
                  </div>
                ) : null}
                <div className="sd-xgd">
                  <dt>Projected goal difference</dt>
                  <dd>{signed(Number((model.h - model.a).toFixed(2)))}</dd>
                </div>
              </dl>
              <p className="sd-fine">
                VQ forecast · experimental · 90 minutes
                {held
                  ? " · Goals markets for this league are under review"
                  : ""}
              </p>
            </>
          ) : (
            <p className="sd-fine">
              {report?.reason || (reportState === "loading" || reportState === "idle" ? "Loading match research…" : reportState === "error" ? "Match research unavailable; it will retry." : "No VQ forecast for this match yet.")} These probabilities come from sportsbooks, with the margin removed.
            </p>
          )}
        </>
      ) : (
        report ? <p className="sd-fine" role="status">{report.reason ?? "No validated VQ forecast for this match."}</p> :
          <ResearchStatus state={reportState} access={researchAccess} what="VQ’s forecast and match research" />
      )}
    </Panel>
  );
}

/** A match in play: the live board's score and clock in place of the pre-match outlook. */
function InPlay({ m }: { m: Featured }) {
  const { game, live } = m;
  const score = live ? scoreLine(live) : null;
  return (
    <Panel
      area="fore"
      title={
        <>
          Live · {abbr(game.home)} v {abbr(game.away)}
        </>
      }
    >
      <div
        className="sd-matchup"
        style={
          {
            "--home": clubColor(game.home.provider_id) ?? "#5a2a3a",
            "--away": clubColor(game.away.provider_id) ?? "#1f3150",
          } as CSSProperties
        }
      >
        <div className="sd-side">
          <Crest team={game.home} size={64} />
          <b>{game.home.name}</b>
        </div>
        <div className="sd-vs sd-inplay">
          <span className="sd-live">Live</span>
          {score ? (
            <b aria-label={`${game.home.name} ${live!.home.score}, ${game.away.name} ${live!.away.score}`}>
              {score}
            </b>
          ) : null}
          <small>
            {live?.detail || `Kicked off ${clock.format(new Date(game.start_time))} ET`}
            {game.venue ? ` · ${game.venue}` : ""}
          </small>
        </div>
        <div className="sd-side">
          <Crest team={game.away} size={64} />
          <b>{game.away.name}</b>
        </div>
      </div>
      <p className="sd-fine">
        In play. The forecast and pre-match prices close at kickoff; the score and in-game prices
        update in Live now below.
      </p>
    </Panel>
  );
}

function Form({
  game,
  report,
  access,
  reportState,
}: {
  game: SportGame;
  report?: Report;
  access: boolean;
  reportState?: CompetitionReportState;
}) {
  if (!access || !report) return <Panel area="form" title={<>Recent form &amp; head-to-head (last 5)</>}>
    <ResearchStatus state={reportState} access={access} what="recent form and head-to-head research" />
  </Panel>;
  const short = (name: string) =>
    name === game.home.name
      ? abbr(game.home)
      : name === game.away.name
        ? abbr(game.away)
        : name;
  const row = (t: Report["home"], team: SportGame["home"]) => {
    // research() lists the latest first; show them oldest to newest, latest on the right.
    const results = t.recent
      .map((m) => {
        const d = (m.hg - m.ag) * (m.home === t.name ? 1 : -1);
        return d === 0 ? "D" : d > 0 ? "W" : "L";
      })
      .reverse();
    return (
      <div className="sd-form-row" key={t.name}>
        <Crest team={team} size={22} />
        <b>{team.short_name || team.name}</b>
        <span
          className="sd-wdl"
          role="img"
          aria-label={results.length ? `Last ${results.length}: ${results.join(" ")}, latest last` : "No verified recent results"}
        >
          {!results.length && <small>—</small>}
          {results.map((r, i) => (
            <i key={i} data-r={r} aria-hidden="true">
              {r}
            </i>
          ))}
        </span>
        {t.overall ? (
          <small>
            GF <b>{t.overall.scored.toFixed(1)}</b> GA{" "}
            <b>{t.overall.allowed.toFixed(1)}</b>
          </small>
        ) : null}
      </div>
    );
  };
  return (
    <Panel area="form" title={<>Recent form &amp; head-to-head (last 5)</>}>
      {row(report.home, game.home)}
      {row(report.away, game.away)}
      {!!report.missing && <p className="sd-fine" role="status">Partial history · {report.missing} periods unavailable. Recorded games only.</p>}
      <div className="sd-h2h">
        <span>Head-to-head</span>
        {report.meetings.length ? (
          report.meetings.slice(0, 2).map((m) => (
            <b key={m.date + m.home}>
              {short(m.home)} {m.hg}–{m.ag} {short(m.away)}
            </b>
          ))
        ) : (
          <small>No verified meetings on file for this competition</small>
        )}
      </div>
      <p className="sd-fine">
        Recent competition games · GF/GA per game this season
        {report.through ? ` · results through ${report.through}` : ""}
      </p>
      <div className="sd-form-details epl-report">
        { (report.home.overall || report.away.overall) ? <><RecordRows r={report} venue={false} /><RecordRows r={report} venue /></> : <p>No verified season records for these teams.</p> }
        <details><summary>Last five results by team</summary>{[report.home, report.away].map(t => <section key={t.name}><strong>{t.name}</strong>{t.recent.length ? t.recent.map((r,i) => <p key={`${r.date}:${i}`}>{r.date} · {r.home} {r.hg}–{r.ag} {r.away}</p>) : <p>No verified recent results.</p>}</section>)}</details>
        <details><summary>Head-to-head · up to five in this competition</summary>{report.meetings.length ? report.meetings.slice(0,5).map((r,i) => <p key={`${r.date}:${i}`}>{r.date} · {r.home} {r.hg}–{r.ag} {r.away}</p>) : <p>No verified meetings in this window.</p>}</details>
        {report.match?.meetings.length ? <details><summary>Head-to-head across competitions</summary>{report.match.meetings.map(r => <p key={r.event}>{r.kickoff.slice(0,10)} · {r.competition ?? "Competition unreported"} · {r.home.name} {r.home.score}–{r.away.score} {r.away.name}{r.finish ? ` · ${r.finish}` : ""}</p>)}</details> : null}
      </div>
    </Panel>
  );
}

/** Only the verified ESPN summary returned by the member report. Missing stats are not zero. */
function MatchContext({ match }: { match: SoccerMatchPage }) {
  return <Panel area="context" title={<>Reported match stats · {match.home.abbreviation ?? match.home.name} v {match.away.abbreviation ?? match.away.name}</>}>
    <div className="sd-form-details epl-report">
      {match.stats.length ? match.stats.map(s => <div className="epl-row" key={s.label}><b>{s.home}</b>{s.label}<b>{s.away}</b></div>) : <p>Match stats unavailable from ESPN.</p>}
      {match.events.length ? <details><summary>Goals, assists &amp; cards</summary>{match.events.map((e,i)=> <p key={i}>{e.minute} · {e.side ? match[e.side].name : "Team unreported"} · {e.kind.replaceAll("-"," ")} · {e.player ?? "Player unreported"}{e.assist ? ` · Assist ${e.assist}` : ""}</p>)}</details> : <p>No verified events on file.</p>}
    </div>
    <small className="sd-fine">ESPN · checked {clock.format(new Date(match.retrieved_at))} ET · Reported stats only</small>
  </Panel>;
}

function Lineups({ game, now, league = "eng.1" }: { game: SportGame; now: number; league?: Competition }) {
  const { open, data, failed } = useSoccerLineups(
    game.provider_id,
    game.start_time,
    undefined,
    league,
  );
  const confirmed = data?.state === "confirmed" ? data : null;
  const title = (
    <>
      {confirmed ? "Confirmed lineups" : "Lineups"} · {abbr(game.home)} v{" "}
      {abbr(game.away)}
    </>
  );
  const checkFrom = Date.parse(game.start_time) - 2 * 3600_000;
  return (
    <Panel area="line" title={title}>
      <p className="sd-line-head">
        <b>Lineups</b>
        <span className="sd-badge" data-on={confirmed ? "" : undefined}>
          {confirmed ? "Confirmed" : "Pending"}
        </span>
      </p>
      {confirmed ? (
        <>
          <p className="sd-fine">
            ESPN · Checked {clock.format(new Date(confirmed.retrievedAt))} ET
          </p>
          <XI teams={confirmed.teams} game={game} />
        </>
      ) : (
        <p className="sd-fine">
          {failed
            ? "Lineups couldn’t load from ESPN. We’ll try again."
            : open
              ? "Clubs name their starting XI about an hour before kickoff. Checking ESPN every two minutes."
              : now < checkFrom
                ? `Clubs name their starting XI about an hour before kickoff. We check ESPN from ${dayClock.format(new Date(checkFrom))} ET.`
                : "Lineups are no longer being checked for this match."}
        </p>
      )}
    </Panel>
  );
}

function XI({ teams, game }: { teams: LineupSide[]; game: SportGame }) {
  const home = teams.find((t) => t.side === "home");
  const away = teams.find((t) => t.side === "away");
  if (!home || !away) return null;
  const list = (t: LineupSide) => xiRows(t).flat();
  return (
    <>
      <div className="sd-xi-head">
        <span>
          <Crest team={game.home} size={30} />
          <b>
            {home.abbr}
            <small>{home.formation ?? "—"}</small>
          </b>
        </span>
        <span>vs</span>
        <span>
          <b>
            {away.abbr}
            <small>{away.formation ?? "—"}</small>
          </b>
          <Crest team={game.away} size={30} />
        </span>
      </div>
      {/* Phones: one compact line per club. Desktop: both XIs side by side. */}
      {[home, away].map((t) => (
        <p className="sd-quick" key={t.side}>
          <b>
            {t.abbr} {t.formation ?? ""}
          </b>{" "}
          {list(t)
            .map(
              (p) =>
                `${p.number ? p.number + " " : ""}${p.name.split(" ").slice(-1)[0]}${p.pos ? ` (${p.pos})` : ""}`,
            )
            .join(" · ")}
        </p>
      ))}
      <div className="sd-xi">
        {[home, away].map((t) => (
          <ol key={t.side} aria-label={`${t.abbr} starting XI`}>
            {list(t).map((p) => (
              <li key={p.id ?? p.name}>
                <i>{p.number ?? "–"}</i>
                <span>{p.name}</span>
                {p.pos ? <small>{p.pos}</small> : null}
              </li>
            ))}
          </ol>
        ))}
      </div>
    </>
  );
}

function Books({
  m,
  lines,
  access,
  now,
  propState,
}: {
  m: Featured;
  lines: QuoteRow[];
  access: boolean;
  now: number;
  propState: PropState;
}) {
  const { game } = m;
  const inPlay = m.state === "live";
  const c = useMemo(
    () => bookComparison(lines, game.id, now),
    [lines, game.id, now],
  );
  if (!access) return <Panel area="books" title={<>Book comparison · {abbr(game.home)} v {abbr(game.away)}</>}>
    {propState === "loading" ? <p className="sd-fine" role="status">Loading match prices…</p> : propState === "error" ? <p className="sd-fine" role="status">Match prices could not load.</p> : <Locked what="verified match prices" />}
  </Panel>;
  if (inPlay)
    return (
      <Panel area="books" title={<>Book comparison · {abbr(game.home)} to win</>}>
        <p className="sd-fine">Pre-match prices closed at kickoff. In-game prices are in Live now below.</p>
      </Panel>
    );
  return (
    <Panel area="books" title={<>Book comparison · {abbr(game.home)} to win</>}>
      {c.home.length ? (
        <>
          <div className="sd-book-tiles">
            {c.home.slice(0, 3).map((q, i) => (
              <span key={q.book} data-best={i === 0 ? "" : undefined}>
                <b>{signed(q.price)}</b>
                <small>{q.book}</small>
              </span>
            ))}
          </div>
          <p className="sd-book-rest">
            {c.draw[0] ? (
              <>
                Draw <b>{signed(c.draw[0].price)}</b> {c.draw[0].book}
              </>
            ) : null}
            {c.draw[0] && c.away[0] ? " · " : null}
            {c.away[0] ? (
              <>
                {game.away.short_name || game.away.name}{" "}
                <b>{signed(c.away[0].price)}</b> {c.away[0].book}
              </>
            ) : null}
          </p>
          <p className="sd-fine">
            Best price first · {c.home.length}{" "}
            {c.home.length === 1 ? "book" : "books"} · quoted{" "}
            {dayClock.format(new Date(c.home[0].observedAt))} ET
          </p>
        </>
      ) : (
        <p className="sd-fine">{propState === "error" ? "Match-result prices could not load." : "No recent match-result prices for this match."}</p>
      )}
      {m.total ? <p className="sd-book-rest">Over {m.total.line} <b>{signed(m.total.over.price)}</b> {m.total.over.book} · Under {m.total.line} <b>{signed(m.total.under.price)}</b> {m.total.under.book} · quoted {dayClock.format(new Date(m.total.observedAt))} ET</p> : null}
    </Panel>
  );
}

type Filter = "all" | "goal" | "shots" | "assists";
const FILTERS: [Filter, string][] = [
  ["all", "All props"],
  ["goal", "Anytime goal"],
  ["shots", "1+ shots on target"],
  ["assists", "1+ assists"],
];

export function PropFinder({
  matches,
  quotes,
  access,
  propState,
  now,
  slip,
  league = "eng.1",
}: Pick<MatchdayProps,"matches"|"quotes"|"access"|"propState"|"now"|"league"> & { slip: LaySlipApi }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [all, setAll] = useState(false);
  const { cards, total } = useMemo(() => {
    const games = matches
      .filter((m) => m.state === "upcoming" && !m.game.start_time_tbd)
      .map((m) => m.game);
    const map = new Map(
      games.map((g) => [g.id, matchProps(quotes, g.id, now)]),
    );
    const total = [...map.values()].reduce(
      (n, p) => n + p.scorers.length + p.shots.length + p.assists.length,
      0,
    );
    return { cards: soccerCards(games, map, 400), total };
  }, [matches, quotes, now]);
  const pick = (c: SoccerCard): PropRow | null =>
    filter === "goal"
      ? c.scorer
      : filter === "shots"
        ? c.shots
        : filter === "assists"
          ? c.assist
          : (c.scorer ?? c.shots ?? c.assist);
  const list =
    filter === "all"
      ? cards
      : cards
          .filter((c) => pick(c))
          .sort(
            (a, b) =>
              pick(b)!.implied - pick(a)!.implied ||
              a.player.localeCompare(b.player),
          );
  const shown = all ? list : list.slice(0, SHOWN);
  return (
    <Panel
      area="props"
      tone="gold"
      title={<>Prop finder · anytime goalscorers &amp; player props</>}
    >
      <p className="sd-sub">
        {access && propState === "ready"
          ? `${total} props · best price across books`
          : "Best price across books"}
      </p>
      {propState !== "ready" ? (
        <p className="sd-fine" role="status">
          {propState === "error"
            ? "Player prices could not load."
            : "Loading player prices…"}
        </p>
      ) : !access ? (
        <Locked what="available player prices" />
      ) : !cards.length ? (
        <p className="sd-fine">
          No recent player prices on file for these fixtures. Market coverage varies by competition and book.
        </p>
      ) : (
        <>
          <div className="sd-filters" role="group" aria-label="Prop market">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => {
                  setFilter(id);
                  setAll(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {list.length === 0 ? <p className="sd-fine" role="status">No recent prices for this player market in this competition.</p> : null}
          <ul className="sd-props" data-all={all ? "" : undefined}>
            {shown.map((c) => (
              <PropCard
                key={`${c.gameId}:${c.player}`}
                c={c}
                main={pick(c)!}
                filter={filter}
                slip={slip}
                league={league}
              />
            ))}
          </ul>
          {list.length > SHOWN ? (
            <button
              type="button"
              className="sd-more"
              aria-expanded={all}
              onClick={() => setAll((v) => !v)}
            >
              {all
                ? "Show fewer player props"
                : `Tap to view ${list.length - SHOWN} more player props`}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          ) : null}
        </>
      )}
      <p className="sd-fine">
        Sportsbook prices, not picks · implied = the chance the best price
        implies, margin included
      </p>
    </Panel>
  );
}

function PropCard({
  c,
  main,
  filter,
  slip,
  league,
}: {
  c: SoccerCard;
  main: PropRow;
  filter: Filter;
  slip: LaySlipApi;
  league: Competition;
}) {
  const { game } = c;
  // Standard soccer prices carry the selected book's snapshot observation, not kickoff
  // or the render clock. This is a checked time, not a live/executable price claim.
  const observedAt = Date.parse(main.best.observedAt);
  const label =
    main === c.scorer
      ? "Anytime goal"
      : main === c.shots
        ? `${Math.ceil(main.line ?? 0.5)}+ shots on target`
        : `${Math.ceil(main.line ?? 0.5)}+ assists`;
  const others = [
    c.shots && c.shots !== main
      ? `Shots on target ${Math.ceil(c.shots.line ?? 0.5)}+ (${signed(c.shots.best.price)} ${c.shots.best.book})`
      : null,
    c.assist && c.assist !== main
      ? `Assists ${Math.ceil(c.assist.line ?? 0.5)}+ (${signed(c.assist.best.price)} ${c.assist.best.book})`
      : null,
    c.scorer && c.scorer !== main && filter !== "all"
      ? `Anytime goal (${signed(c.scorer.best.price)} ${c.scorer.best.book})`
      : null,
  ].filter(Boolean);
  const match = c.club
    ? c.club.side === "home"
      ? `${c.club.abbr} v ${abbr(game.away)}`
      : `${c.club.abbr} @ ${abbr(game.home)}`
    : `${abbr(game.home)} v ${abbr(game.away)}`;
  return (
    <li className="sd-prop">
      <PlayerAvatar player={c.player} photo={c.photo} club={c.club} />
      <div className="sd-prop-body">
        <div className="sd-prop-head">
          <p className="sd-prop-name">
            <b>{c.player}</b>
            {c.club ? (
              <small>
                {" "}
                ({c.club.abbr}
                {c.club.number ? ` · #${c.club.number}` : ""})
              </small>
            ) : null}
          </p>
          <p className="sd-prop-price">
            <b>{signed(main.best.price)}</b> <span>{label}</span>
          </p>
          <AddToSlip c={c} row={main} label={label} slip={slip} />
        </div>
        <p className="sd-prop-meta">
          {match} · {dayClock.format(new Date(game.start_time))}
        </p>
        {others.length ? (
          <p className="sd-prop-meta">{others.join(" · ")}</p>
        ) : null}
        <p className="sd-prop-meta">
          {pct0(main.implied)} implied probability · {main.best.book}
          {main.quotes.length > 1
            ? ` · best of ${main.quotes.length} books`
            : ""}
          {Number.isFinite(observedAt) ? (
            <>
              {" · Checked "}
              <time dateTime={new Date(observedAt).toISOString()}>
                {dayClock.format(new Date(observedAt))} ET
              </time>
            </>
          ) : " · Check time unavailable"}
        </p>
        {HISTORY.has(league) ? (
          <CardHistory c={c} main={main} league={league} />
        ) : null}
      </div>
    </li>
  );
}

/**
 * Competitions with recorded player appearances: every one. A cup fixture's history spans all the
 * competitions we store, since a club plays only a few cup games a year.
 */
const HISTORY = new Set<Competition>([
  "eng.1",
  "esp.1",
  "fra.1",
  "ita.1",
  "ger.1",
  "por.1",
  "ned.1",
  "tur.1",
  "ksa.1",
  "sco.1",
  "bra.1",
  "uefa.champions",
  "uefa.europa",
  "eng.fa",
  "ita.coppa_italia",
]);
const CUPS = new Set<Competition>([
  "uefa.champions",
  "uefa.europa",
  "eng.fa",
  "ita.coppa_italia",
]);

/** The player's recent games at this line, read only when asked for (one match's history). */
function CardHistory({
  c,
  main,
  league,
}: {
  c: SoccerCard;
  main: PropRow;
  league: Competition;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        className="sd-prop-form"
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        Recent form
      </button>
    );
  return <OpenHistory c={c} main={main} league={league} />;
}

function OpenHistory({
  c,
  main,
  league,
}: {
  c: SoccerCard;
  main: PropRow;
  league: Competition;
}) {
  const epl = league === "eng.1";
  const eplLog = usePlayerLog(c.game.id, epl);
  const leagueLog = useCompetitionPlayerLog(league, c.game, !epl);
  const log = epl ? eplLog : leagueLog;
  const { data } = useSoccerLineups(
    c.game.provider_id,
    c.game.start_time,
    undefined,
    league,
  );
  const market =
    main === c.scorer ? "goals" : main === c.shots ? "shots" : "assists";
  if (!log)
    return (
      <p className="sd-prop-meta" role="status">
        Loading recent form…
      </p>
    );
  return (
    <History.Provider value={log}>
      <PlayerHistory
        r={main}
        game={c.game}
        market={market}
        lineups={data}
        leagueName={epl ? "EPL" : SHORT[league] ?? "league"}
        allCompetitions={CUPS.has(league)}
        defaultOpen
        fallback={
          <p className="sd-prop-meta">
            No verified match history for this player yet.
          </p>
        }
      />
    </History.Provider>
  );
}

const SHORT: Partial<Record<Competition, string>> = {
  "esp.1": "LaLiga",
  "fra.1": "Ligue 1",
  "ita.1": "Serie A",
  "ger.1": "Bundesliga",
  "por.1": "Liga Portugal",
  "ned.1": "Eredivisie",
  "tur.1": "Süper Lig",
  "ksa.1": "Saudi Pro League",
  "sco.1": "Premiership",
  "bra.1": "Brasileirão",
};

/** Adds the card's line to the lay slip at the best book's price, or takes it off again. */
function AddToSlip({
  c,
  row,
  label,
  slip,
}: {
  c: SoccerCard;
  row: PropRow;
  label: string;
  slip: LaySlipApi;
}) {
  const leg = soccerSlipLeg(c, row, Date.now());
  const on = leg ? hasLeg(slip.legs, leg.key) : false;
  const full = !on && slipFull(slip.legs.filter(l => !legClosed(l, Date.now())));
  return (
    <button
      type="button"
      className="sd-add"
      aria-pressed={on}
      disabled={!leg || full}
      title={
        !leg
          ? "This price can no longer be added"
          : full
            ? `Your slip holds ${SLIP_MAX} regular legs`
            : undefined
      }
      aria-label={`${on ? "Remove" : "Add"} ${c.player} ${label.toLowerCase()} at ${signed(row.best.price)} (${row.best.book}) ${on ? "from" : "to"} your slip`}
      onClick={() => {
        // Re-read the clock: the card may have been open since the quote expired.
        const fresh = soccerSlipLeg(c, row, Date.now());
        if (on && leg) slip.remove(leg.key);
        else if (fresh) slip.toggle(fresh);
      }}
    >
      {on ? (
        <Check size={18} aria-hidden="true" />
      ) : (
        <Plus size={18} aria-hidden="true" />
      )}
    </button>
  );
}
