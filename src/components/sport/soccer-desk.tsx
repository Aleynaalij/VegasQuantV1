"use client";

import { deskCoverageNote, lineCoverage, type DeskLoad, type QuoteTime } from "@/lib/data-state";
import { useBoard } from "@/lib/use-competition-board";
import { gameStartLabel } from "@/components/game-start-label";
import { History, usePlayerLog, useCompetitionPlayerLog, PlayerHistory } from "./epl-player-form";
import type { Market } from "@/lib/epl-player-form";
import CompetitionBooks from "./competition-books";
import CompetitionPanel from "./competition-panel";
import { EplReport, useReports } from "./epl-report";
import type { Report } from "@/lib/epl-research";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { competitions, easternDay, soccerCapabilities, type Board, type Competition } from "@/lib/soccer-competitions";
import type { QuoteRow } from "@/lib/best-price";
import type { SportGame } from "@/lib/sport-contract";
import { useSoccerFeed, type PropState } from "@/lib/use-soccer-feed";
import {
  byDay,
  fanduelRows,
  matchProps,
  matchState,
  PROP_BOOKS,
  propsEta,
  soccerDesk,
  type PropRow,
  type SoccerMatch,
} from "@/lib/soccer-desk";
import "./soccer-desk.css";
import Link from "next/link";
import { soccerMatchHref } from "@/lib/soccer-match";
import LiveNow from "./live-now";
import TeamBadge from "../team-badge";
import { CalendarDays, ChevronDown } from "lucide-react";
import DeskResearchSection from "../research/desk-research-section";
import ResearchMembersNote from "../research/research-members-note";
import { DeskHero, DeskTabs } from "./desk-frame";
import DeskResearch from "./desk-research";
import type { LiveGame } from "@/lib/live-scores";
import { verifiedSoccerClubId, playerFace, soccerCards } from "@/lib/soccer-player-cards";
import SoccerPlayerRail, { PlayerAvatar } from "./soccer-player-rail";
import SoccerLineups, { LineupTag } from "./soccer-lineups";
import { useSoccerLineups } from "@/lib/use-soccer-lineups";
import { lineupStatus } from "@/lib/soccer-lineups";
import SoccerMatchday from "./soccer-matchday";
import { useCompetitionFeed } from "@/lib/use-competition-feed";
import { useCompetitionReport } from "@/lib/use-competition-report";

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const pct = (p: number) => `${Math.round(p * 100)}%`;
const quotedAt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const SHOWN = 6;
const matchLabels = {
  final: "Full time",
  pending: "Awaiting match update",
  delayed: "Delayed",
  live: "In play",
  off: "Match interrupted or cancelled",
};

// Move only the horizontal strip. Scrolling the entire page can hide the heading.
function useCenteredChoice(value: string | undefined) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = rail.current;
    const choice = row?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"]');
    if (row && choice)
      row.scrollLeft = choice.offsetLeft - (row.clientWidth - choice.offsetWidth) / 2;
  }, [value]);
  return rail;
}

export default function SoccerDesk({
  framed = false,
}: {
  /** The tabbed desk: a pitch hero, then Fixtures / Research. */
  framed?: boolean;
} = {}) {
  const slug = useSearchParams().get("league");
  const routeLeague = competitions.find(([id]) => id === slug)?.[0] ?? "eng.1";
  // pushState changes the URL before the App Router's search-param render commits.
  // Switch the keyed desk immediately on this discrete selection so an old report
  // cannot remain interactive while the selector/URL already names a new league.
  const [pendingLeague, setPendingLeague] = useState<Competition | null>(null);
  const league = pendingLeague ?? routeLeague;
  useEffect(() => {
    if (pendingLeague === routeLeague) setPendingLeague(null);
  }, [pendingLeague, routeLeague]);
  useEffect(() => {
    const reset = () => setPendingLeague(null);
    window.addEventListener("popstate", reset);
    return () => window.removeEventListener("popstate", reset);
  }, []);
  const tabs = competitions.filter(([id], i) => i < (framed ? 5 : 8) || id === league);
  const rail = useCenteredChoice(league);
  function choose(id: string) {
    const selected = competitions.find(([key]) => key === id)?.[0];
    if (!selected || selected === league) return;
    setPendingLeague(selected);
    const url = new URL(window.location.href);
    if (id === "eng.1") url.searchParams.delete("league");
    else url.searchParams.set("league", id);
    url.searchParams.delete("tab");
    url.hash = "";
    window.history.pushState(null, "", url);
  }
  if (framed) {
    // Redesigned desk (Mike, Dec 13): the league pills sit inside the desk's ribbon.
    const picker = (
      <nav className="soccer-picker" aria-label="Soccer competitions">
        <div className="soccer-leagues" ref={rail}>
          {tabs.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={league === id} onClick={() => choose(id)}>
              {id === "eng.1" ? "EPL" : id === "uefa.champions" ? "Champions League" : name}
            </button>
          ))}
        </div>
        <label>
          All {competitions.length} <ChevronDown size={16} aria-hidden />
          <select aria-label="Competition" value={league} onChange={e => choose(e.target.value)}>
            {competitions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </nav>
    );
    return league === "eng.1" ? <PremierLeague framed picker={picker} /> :
      <CompetitionDesk key={league} league={league} picker={picker} />;
  }
  return (
    <>
      <nav className="soccer-picker" aria-label="Soccer competitions">
        <div className="soccer-picker-title">
          <strong>Competitions</strong>
          <label>
            All {competitions.length} <ChevronDown size={16} aria-hidden />
            <select aria-label="Competition" value={league} onChange={e => choose(e.target.value)}>
              {competitions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="soccer-leagues" ref={rail} role="tablist" aria-label="Featured competitions">
          {tabs.map(([id, name], i) => (
            <button key={id} type="button" id={`league-${id}`} role="tab"
              aria-selected={league === id} aria-controls="soccer-board"
              tabIndex={league === id ? 0 : -1} onClick={() => choose(id)}
              onKeyDown={e => {
                const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 :
                  e.key === "ArrowRight" ? (i + 1) % tabs.length :
                  e.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length : null;
                if (next === null) return;
                e.preventDefault();
                const target = tabs[next][0];
                document.getElementById(`league-${target}`)?.focus();
                choose(target);
              }}>
              {id === "eng.1" ? "EPL" : id === "uefa.champions" ? "Champions League" : name}
            </button>
          ))}
        </div>
      </nav>
      <div role="tabpanel" id="soccer-board" aria-labelledby={`league-${league}`}>
        <LeagueCapabilities league={league} />
        {league === "eng.1" ? <PremierLeague framed={framed} /> :
          <CompetitionDesk key={league} league={league} />}
      </div>
    </>
  );
}

/** States what this league's desk carries, so a quiet league never reads as broken. */
function LeagueCapabilities({ league }: { league: Competition }) {
  const { has, variable } = soccerCapabilities(league);
  return <p className="soccer-caps" data-league={league}>
    <b>On this desk:</b> {has.join(" · ")}.
    {variable.length ? <> Coverage varies by fixture for {variable.join(" and ")}.</> : null}
  </p>;
}

function Matchdays({ days, children }: {
  days: ReturnType<typeof byDay>;
  children: (matches: SoccerMatch[]) => ReactNode;
}) {
  const [selected, setSelected] = useState<string>();
  const active = days.find(d => d.day === selected) ??
    days.find(d => d.matches.some(m => m.state === "live")) ?? days[0];
  const strip = useCenteredChoice(active?.day);
  if (!active) return null;
  return (
    <section className="soccer-day" aria-label={active.day}>
      {days.length > 1 && (
        <div ref={strip} className="soccer-dates" role="group" aria-label="Match dates in Eastern time">
          {days.map(({day, matches}) => (
            <button type="button" key={day} aria-pressed={day === active.day}
              onClick={() => setSelected(day)}>
              {day.replace(/^([A-Za-z]{3})[a-z]+, /, "$1 ")}
              <small>{matches.length} {matches.length === 1 ? "match" : "matches"}</small>
            </button>
          ))}
        </div>
      )}
      <h2>{active.day} <span>ET</span></h2>
      {children(active.matches)}
    </section>
  );
}

type Filter = "Today" | "Live" | "Upcoming" | "All";

function useFixtureFilter() {
  const [filter, setFilter] = useState<Filter>("All");
  const buttonRef = useRef<HTMLButtonElement>(null);
  function choose(next: Filter) {
    if (buttonRef.current?.getAttribute("aria-selected") === "false")
      buttonRef.current.click();
    setFilter(next === filter ? "All" : next);
  }
  return { filter, choose, buttonRef };
}

function SoccerHero({ title, id, counts, choose, filter, span }: {
  title: string;
  id: string;
  counts: Record<Exclude<Filter,"All">, number | null>;
  choose: (filter: Filter) => void;
  filter: Filter;
  span: number;
}) {
  return (
    <DeskHero sport="soccer" title={title} deskName="Soccer Desk" headingId={id} stats={[]}
      cue={`Next ${span} days · Eastern time`} competitionHeading>
      <div className="soccer-counts" role="group" aria-label="Filter fixtures">
        {(["Today","Live","Upcoming"] as const).map(key => (
          <button type="button" key={key} onClick={() => choose(key)}
            aria-pressed={key === filter} className={key === "Live" && counts.Live ? "has-live" : undefined}>
            <strong>{counts[key] ?? "—"}</strong>
            <span>{key}</span>
          </button>
        ))}
      </div>
    </DeskHero>
  );
}

/** The redesigned desk's ribbon: title, league pills, then the fixture counts beside the tabs. */
function SoccerRibbon({ title, id, counts, choose, filter, picker }: {
  title: string;
  id: string;
  counts: Record<Exclude<Filter,"All">, number | null>;
  choose: (filter: Filter) => void;
  filter: Filter;
  picker: ReactNode;
}) {
  const n = (v: number | null) => (v === null ? "—" : v);
  return (
    <>
      <header className="sd-head vq-desk-title-row" data-vq-desk-title="soccer">
        <h1 id={id}>Soccer Desk</h1>
        <h2 className="vq-desk-competition">{title}</h2>
        <p>Today: {n(counts.Today)} {counts.Today === 1 ? "match" : "matches"} · {n(counts.Upcoming)} upcoming</p>
      </header>
      {picker}
      <div className="soccer-counts" role="group" aria-label="Filter fixtures">
        <span className="sd-league-name">{title}:</span>
        {(["Today","Live","Upcoming"] as const).map(key => (
          <button type="button" key={key} onClick={() => choose(key)}
            aria-pressed={key === filter} className={key === "Live" && counts.Live ? "has-live" : undefined}>
            <strong>{n(counts[key])}</strong>
            <span>{key}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function FilterBar({ filter, clear }: { filter: Filter; clear: () => void }) {
  if (filter === "All") return null;
  return <div className="soccer-filter"><strong>{filter} matches</strong>
    <button type="button" onClick={clear}>All fixtures ×</button></div>;
}

function groups(matches: SoccerMatch[], now: number) {
  const date = easternDay.format(now);
  return {
    All: matches,
    Today: matches.filter(m => easternDay.format(Date.parse(m.game.start_time)) === date),
    Live: matches.filter(m => m.state === "live"),
    Upcoming: matches.filter(m => m.state === "upcoming"),
  };
}

function PremierLeague({ framed, picker }: { framed: boolean; picker?: ReactNode }) {
  const { page, error, now, quotes, lines, propState, retry } = useSoccerFeed();
  // The fixtures the desk actually shows: matchLines keeps only a complete, fresh three-way
  // result from any book, so a lone or expired price never counts as covered (Elo, Dec 27).
  const matches = useMemo(() => (page ? soccerDesk(page, now, lines) : []), [page, now, lines]);
  const coverage = useMemo(() => {
    const load: DeskLoad = !page ? (error ? "unavailable" : "loading") : !page.access ? "locked" : error ? "stale" : "ready";
    const eligible = matches.filter((m) => m.state === "upcoming" && !m.game.start_time_tbd);
    const times: Record<string, QuoteTime> = {};
    for (const m of eligible)
      if (m.result) times[m.game.id] = { observedAt: m.result.observedAt, stale: false };
    const text = deskCoverageNote(load, lineCoverage(times, eligible.map((m) => m.game.id)), {
      book: "Sportsbook",
      now,
      noun: "match",
      market: "match odds",
    });
    return { load, text };
  }, [page, error, now, matches]);
  const { filter, choose, buttonRef } = useFixtureFilter();
  const [scores, setScores] = useState<LiveGame[] | null>(null);
  const sets = useMemo(() => groups(matches, now), [matches, now]);
  const days = byDay(sets[filter]);
  const liveCount = scores ? new Set(scores.filter(g => g.state === "in").map(g => g.id)).size : null;
  const reports = useReports(page?.access ? page.games : undefined);
  const active = page?.access ? reports.filter(r => page.games.some(g =>
    g.id === r.id && g.start_time === r.start && g.home.name === r.home.name &&
    g.away.name === r.away.name && !g.start_time_tbd && matchState(g, now) === "upcoming"
  )) : [];
  // Player cards: members only, upcoming matches with a confirmed kickoff.
  function cardsFor(matches: SoccerMatch[]) {
    if (!page?.access) return [];
    const games = matches.filter(m => !m.game.start_time_tbd && m.state === "upcoming")
      .map(m => m.game);
    return soccerCards(
      games,
      new Map(games.map((g) => [g.id, matchProps(quotes, g.id, now)])),
    );
  }
  const counts = {
    Today: page ? sets.Today.length : null,
    Live: liveCount ?? (page ? sets.Live.length : null),
    Upcoming: page ? sets.Upcoming.length : null,
  };
  const hero = picker ? (
    <SoccerRibbon title="Premier League" id="soccer-desk-title" picker={picker}
      filter={filter} choose={choose} counts={counts} />
  ) : (
    <SoccerHero title="Premier League" id="soccer-desk-title" span={10}
      filter={filter} choose={choose} counts={counts} />
  );
  const bookRows = useMemo(
    () => (page?.access ? [...fanduelRows(page.markets), ...lines] : []),
    [page, lines],
  );
  const fixtures = (
    <>
      <FilterBar filter={filter} clear={() => choose("All")} />
      <div hidden={filter === "Upcoming" || filter === "Today"}>
        <LiveNow sport="soccer" league="eng.1" showPicks={false} onScores={setScores} liveOnly={filter === "Live"} />
      </div>
      {filter === "Live" && liveCount === 0 && <p role="status">No matches live right now.</p>}
      {filter === "Live" && liveCount === null && !sets.Live.length && <p role="status">Live scores unavailable.</p>}
      {filter === "Live" && (scores || !sets.Live.length) ? null : <>
      {error ? (
        <p role="status" className="soccer-desk-note">
          The Premier League schedule could not load.{" "}
          <button type="button" onClick={retry}>
            Retry
          </button>
        </p>
      ) : !page ? (
        <p role="status" className="soccer-desk-note desk-loading">
          Loading fixtures…
        </p>
      ) : !days.length ? (
        <p role="status" className="soccer-desk-note">
          {filter === "Today" ? "No matches today." : "No upcoming Premier League matches."}
        </p>
      ) : (
        <>
          {!page.access ? (
            <p className="soccer-desk-note">
              Sign in as a member to see sportsbook prices.
            </p>
          ) : null}
          <Matchdays key={filter} days={days}>{matches => (
            <>
              {picker ? null : <SoccerPlayerRail key={matches[0].game.id} cards={cardsFor(matches)} />}
              <ul>
                {matches.map((m) => (
                  <Match
                    key={m.game.id}
                    m={m}
                    report={picker ? undefined : active.find(r => r.id === m.game.id)}
                    access={page.access}
                    quotes={quotes}
                    propState={propState}
                    now={now}
                  />
                ))}
              </ul>
            </>
          )}</Matchdays>
        </>
      )}
      </>}
    </>
  );
  if (framed)
    return (
      <section className={picker ? "soccer-desk sd2" : "soccer-desk"} data-competition="eng.1" aria-labelledby="soccer-desk-title">
        {hero}
        <DeskTabs
          sport="soccer"
          label="Premier League desk"
          tabs={[
            {
              id: "fixtures",
              label: "Fixtures",
              icon: CalendarDays,
              buttonRef,
              panel: (
                <>
                  {picker && page ? (
                    <>
                      <SoccerMatchday
                        matches={sets.All}
                        reports={active}
                        quotes={quotes}
                        lines={bookRows}
                        access={page.access}
                        propState={propState}
                        now={now}
                        scores={scores}
                      />
                      <h2 className="sd-all-title">All fixtures</h2>
                    </>
                  ) : null}
                  {fixtures}
                  <p className="desk-fine desk-coverage" role="status" data-coverage={coverage.load}>
                    {coverage.text}
                  </p>
                  <p className="desk-fine">
                    Sportsbook prices, not picks · best price across books ·
                    Match odds % = books’ no-vig consensus · 90 min + stoppage
                  </p>
                  {/* Player research, forecasts and Dealer reports used to be the Research tab. */}
                  {page && (page.access ? <DeskResearchSection sport="soccer" /> : <ResearchMembersNote sport="soccer" />)}
                  <section id="soccer-reports" aria-label="Premier League reports">
                {active.map(r => <EplReport key={r.id} r={r} />)}
                {page?.access && !active.length ? <p className="desk-fine">No pregame forecasts available right now.</p> : null}
                {active[0]?.records?.length ? <details className="epl-report">
                  <summary>League records · through {active[0].through}</summary>
                  <small>W–D–L · points from results before deductions</small>
                  {active[0].records.map(t => <div className="epl-form" key={t.name}>
                    {t.name} <b>{t.wins}–{t.draws}–{t.losses} · {t.points} pts</b>
                  </div>)}
                </details> : null}
                <DeskResearch sport="soccer" />
              
                  </section>
                </>
              ),
            },
          ]}
        />
      </section>
    );
  return (
    <section className="soccer-desk" aria-labelledby="soccer-desk-title">
      {hero}
        <p className="desk-fine">
          This week’s fixtures with the best match result, goals and player
          prices across sportsbooks.
          These are sportsbook prices, not Vegas Quant picks. Match percentages
          are the books’ consensus chances with their margin removed.
          Everything settles on 90 minutes plus stoppage time.
        </p>
      <p className="desk-fine desk-coverage" role="status" data-coverage={coverage.load}>
        {coverage.text}
      </p>
      {fixtures}
      {page && (page.access ? <DeskResearchSection sport="soccer" /> : <ResearchMembersNote sport="soccer" />)}
    </section>
  );
}

function CompetitionDesk({ league, picker }: { league: Competition; picker?: ReactNode }) {
  const [week, setWeek] = useState(0);
  const name = competitions.find(([id]) => id === league)![1];
  const { filter, choose, buttonRef } = useFixtureFilter();
  const current = useBoard(league, 0);
  const { board } = current;
  const sets = groups(matchesFor(board), Date.now());
  const known = board && !board.missing.includes(board.days[0]);
  const scoreboard = useMemo(() => {
    if (!board) return [];
    return board.games.flatMap((game): LiveGame[] => {
      const state = matchState(game, Date.now());
      if (state !== "live" && state !== "final") return [];
      const team = (side: "away" | "home") => ({
        name: game[side].name,
        abbreviation: game[side].abbreviation || game[side].short_name || game[side].name,
        score: game[`${side}_score`],
        teamId: verifiedSoccerClubId(game[side]),
      });
      return [{ id: game.provider_id, state: state === "live" ? "in" : "post",
        start: game.start_time, detail: game.detail ?? "", home: team("home"), away: team("away") }];
    });
  }, [board]);
  const feed = useCompetitionFeed(picker ? board : null);
  const research = useCompetitionReport(league);
  const reset = () => { setWeek(0); choose("All"); };
  const fixtures = <>
    {/* The same matchday as the Premier League: match strip, outlook, props, lineups, books. */}
    {picker && board ? <>
      <SoccerMatchday
        matches={feed.matches}
        reports={research.reports}
        onShow={research.show}
        quotes={feed.quotes}
        lines={feed.lines}
        access={feed.access}
        propState={feed.propState}
        now={feed.now}
        scores={scoreboard}
        league={league}
        leagueName={name}
        reportState={research.state}
        missingDays={board.missing.length}
      />
      <h2 className="sd-all-title">All fixtures</h2>
    </> : null}
    {picker ? <LeagueCapabilities league={league} /> : null}
    <FilterBar filter={filter} clear={reset} />
    {!picker && board && week === 0 && filter === "All" && <CompetitionBooks key={league} board={board} />}
    {week === 0 && (filter === "All" || filter === "Live") && known &&
      <LiveNow sport="soccer" league={league} scoreboard={scoreboard} liveOnly={filter === "Live"} showPicks={false} />}
    {filter === "All" && <nav className="soccer-weeks" aria-label="Fixture weeks">
      <button disabled={week === -1} onClick={() => setWeek(week - 1)}>← Previous</button>
      <button aria-pressed={week === 0} onClick={reset}>Today</button>
      <button disabled={week === 3} onClick={() => setWeek(week + 1)}>Next →</button>
    </nav>}
    {week === 0 ? <FixtureList key={filter} data={current} filter={filter} feed={picker ? feed : undefined} /> :
      <OtherWeek key={week} league={league} week={week} />}
    <p className="desk-fine">ESPN · Times in ET.</p>
  </>;
  const counts = { Today: known ? sets.Today.length : null, Live: known ? sets.Live.length : null,
    Upcoming: board && !board.missing.length ? sets.Upcoming.length : null };
  const pick = (key: Filter) => { setWeek(0); choose(key); };
  return <section className={picker ? "soccer-desk sd2" : "soccer-desk"} data-competition={league} aria-labelledby="competition-name">
    {picker ? (
      <SoccerRibbon title={name} id="competition-name" picker={picker}
        filter={filter} choose={pick} counts={counts} />
    ) : (
      <SoccerHero title={name} id="competition-name" span={7}
        filter={filter} choose={pick} counts={counts} />
    )}
    <DeskTabs sport="soccer" label={name + " desk"} tabs={[
      { id: "fixtures", buttonRef, label: "Fixtures", icon: CalendarDays, panel: <>
        {fixtures}
        {/* Player research and recent results used to be the Research tab. */}
        {(feed.access || research.access) ? <><h2 className="sd-all-title">Soccer-wide player research</h2><DeskResearchSection sport="soccer" /></> : feed.propState === "ready" && (research.state === "locked" || research.state === "idle") ? <ResearchMembersNote sport="soccer" /> : research.state === "error" || feed.propState === "error" ? <p className="desk-fine" role="status">Player research access could not be verified.</p> : null}
        <section id="soccer-reports" aria-label={name + " results"}>
          <RecentResults league={league} />
          <p className="desk-fine">Soccer-wide publications · competition coverage varies.</p>
          <DeskResearch sport="soccer" />
        </section>
      </> },
    ]} />
  </section>;
}

function matchesFor(board: Board | null): SoccerMatch[] {
  return (board?.games ?? []).map(game => ({
    game, state: matchState(game, Date.now()), result: null, total: null,
  }));
}

function OtherWeek({league, week}: {league: Competition; week: number}) {
  const data = useBoard(league, week);
  return <FixtureList data={data} filter="All" />;
}

function RecentResults({league}: {league: Competition}) {
  const data = useBoard(league, -1);
  const { board } = data;
  // Under the fixtures, the fixture list already reports loading and errors.
  if (!board) return <p className="desk-fine" role="status">{data.failed ? "Recent results unavailable." : "Loading recent results…"}</p>;
  const finals = matchesFor(board).filter(m => m.state === "final" &&
    m.game.home_score !== null && m.game.away_score !== null);
  const both = finals.filter(({game}) => game.home_score && game.away_score).length;
  return <section className="soccer-day">
    <h2>Previous 7 days · {finals.length} results</h2>
    <p className="desk-fine">ESPN · {board.days[0]} – {board.days[6]} ET · Final scores only
      {board.missing.length ? " · Partial coverage, missing " + board.missing.join(", ") : ""}</p>
    {finals.length ? <>
      <strong>Both teams scored in {both} of {finals.length} matches</strong>
      <ul>{finals.slice().reverse().map(({game,state}) => <li key={game.id} className="soccer-match">
        <FixtureHeader game={game} state={state} league={league} />
        <CompetitionPanel league={league} game={game} />
        <small>{easternDay.format(Date.parse(game.start_time))} ET</small>
      </li>)}</ul>
    </> : <p>No verified results in this period.</p>}
  </section>;
}

function FixtureList({data, filter, feed}: {data: ReturnType<typeof useBoard>; filter: Filter; feed?: ReturnType<typeof useCompetitionFeed>}) {
  const {board, failed, retry, setRetry, setFailed} = data;
  const again = (
    <button
      onClick={() => {
        setFailed(false);
        setRetry(retry + 1);
      }}
    >
      Retry
    </button>
  );
  if (failed) return <p role="status">Schedule unavailable. {again}</p>;
  if (!board) return <p className="desk-loading" role="status">Loading fixtures…</p>;
  const days = byDay(groups(matchesFor(board), Date.now())[filter]);
  if (filter === "Live" || filter === "Today") {
    if (board.missing.includes(board.days[0])) return <p role="status">Schedule unavailable today. {again}</p>;
    if (filter === "Live") return days.length ? null : <p role="status">No matches live right now.</p>;
  }
  const label = (day: string) =>
    new Date(day).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <>
      <strong>
        {label(board.days[0])} – {label(board.days[6])}
      </strong>
      {board.missing.length ? (
        <p role="status">
          Schedule unavailable for {board.missing.map(label).join(", ")}.{" "}
          {again}
        </p>
      ) : !days.length ? (
        <p role="status">{filter === "Today" ? "No matches today." : filter === "Upcoming" ? "No upcoming matches this week." : "No fixtures listed this week."}</p>
      ) : null}
      <Matchdays days={days}>{matches => (
          <ul>
            {matches.map(({ game, state }) => {
              // A binding may change the game ID to a sportsbook UUID, but must still be this exact
              // provider event, kickoff and pair of club IDs. Never borrow another competition’s quotes.
              const exact = game.id === `${board.league}:${game.provider_id}` && Number.isFinite(Date.parse(game.start_time)) ? feed?.matches.find(m => m.game.provider_id === game.provider_id &&
                Date.parse(m.game.start_time) === Date.parse(game.start_time) &&
                m.game.home.provider_id === game.home.provider_id && m.game.away.provider_id === game.away.provider_id) : undefined;
              return (
                <li key={game.id} className="soccer-match" data-state={state}>
                  <FixtureHeader game={game} state={state} league={data.board?.league} />
                  {data.board && state !== "off" && <CompetitionPanel key={game.id+game.start_time+state} league={data.board.league} game={game} />}
                  {data.board && feed?.access && exact && exact.state === "upcoming" && state === "upcoming" && !game.start_time_tbd && Date.parse(game.start_time) > feed.now && <MatchMarkets m={exact} access={feed.access} quotes={feed.quotes} propState={feed.propState} now={feed.now} league={data.board.league} />}
                  <small>
                    ESPN · {quotedAt.format(new Date(game.updated_at))} ET
                  </small>
                </li>
              );
            })}
          </ul>
      )}</Matchdays>
    </>
  );
}

function FixtureClub({ team, side }: { team: SportGame["home"]; side: "home" | "away" }) {
  // The club's original Vegas Quant emblem by ESPN team ID; never the club's own crest.
  const espnId = verifiedSoccerClubId(team);
  return (
    <span className="soccer-club">
      <span className="soccer-crest" aria-hidden="true">
        <TeamBadge name={team.name} abbr={team.abbreviation} sport="soccer" espnId={espnId} size={36} />
      </span>
      <span className="soccer-club-name">
        {team.name}
        <small data-side={side}>{side === "home" ? "Home" : "Away"}</small>
      </span>
    </span>
  );
}

function FixtureHeader({game,state,league}:Pick<SoccerMatch,"game"|"state"> & {league?: Competition}) {
  const room = league && state !== "off" ? soccerMatchHref(league, game.provider_id) : null;
  const score = (state === "live" || state === "final") && game.home_score !== null && game.away_score !== null;
  return <>
      <div className="soccer-teams">
        <FixtureClub team={game.home} side="home" />
        <b aria-label={score ? "Score" : "Kickoff"}>
          {score
            ? `${game.home_score}–${game.away_score}`
            : "v"}
        </b>
        <FixtureClub team={game.away} side="away" />
      </div>
      <p className="soccer-when">
        <span className="game-phase" data-live={state === "live"}>
        {state === "upcoming"
          ? game.start_time_tbd
            ? "Kickoff time to be confirmed"
            : gameStartLabel(game.start_time, true)
          : state === "off" && /POSTPON/i.test(game.status)
            ? "Postponed"
            : matchLabels[state]}
        </span>
        {game.venue ? ` · ${game.venue}` : ""}
        {room ? <> · <Link prefetch={false} className="soccer-match-link" href={room}>{state === "upcoming" ? "Head-to-head" : "Match page"} →</Link></> : null}
      </p>
  </>;
}

function Match({
  report,
  m,
  access,
  quotes,
  propState,
  now,
}: {
  report?: Report;
  m: SoccerMatch;
  access: boolean;
  quotes: QuoteRow[];
  propState: PropState;
  now: number;
}) {
  const { game, state } = m;
  return (
    <li className="soccer-match" data-state={state}>
      <FixtureHeader game={game} state={state} league="eng.1" />
      {report ? <EplReport r={report} /> : null}
      {!game.start_time_tbd && state !== "off" ? (
        <SoccerLineups event={game.provider_id} start={game.start_time} now={now} />
      ) : null}
      {state === "live" || state === "final" ? (
        game.contributions?.players.length ? (
          <section className="soccer-contributions" aria-label="Goal contributions">
            <strong>Goals + assists</strong>
            {game.contributions.players.map(({ id, name, side, goals, assists }) => (
              <div key={id}>
                <span>{game[side].abbreviation || game[side].name} · {name}</span>
                <b>{goals ?? "—"} G · {assists ?? "—"} A</b>
                <small>{goals !== null && assists !== null ? goals + assists : "—"} G+A</small>
              </div>
            ))}
            <small>ESPN · {quotedAt.format(new Date(game.contributions.source.retrieved_at))} ET · Reported stats only</small>
          </section>
        ) : game.home_score || game.away_score ? (
          <p className="soccer-none">Scorer and assist details unavailable</p>
        ) : null
      ) : null}
      <MatchMarkets m={m} access={access} quotes={quotes} propState={propState} now={now} />
    </li>
  );
}

function MatchMarkets({m, access, quotes, propState, now, league = "eng.1"}: {
  m: SoccerMatch; access: boolean; quotes: QuoteRow[]; propState: PropState; now: number; league?: Competition;
}) {
  const { game, state, result, total } = m;
  const props = useMemo(() => matchProps(quotes, game.id, now), [quotes, game.id, now]);
  return <>
      {state === "upcoming" && !game.start_time_tbd && access ? (
        <dl className="soccer-lines">
          <div>
            <dt>
              Match result · books
              {result ? <Books n={result.books} /> : null}
            </dt>
            {result ? (
              <dd className="soccer-three">
                {(
                  [
                    ["home", game.home.abbreviation || game.home.name],
                    ["draw", "Draw"],
                    ["away", game.away.abbreviation || game.away.name],
                  ] as const
                ).map(([side, label]) => (
                  <span key={side}>
                    <small>{label}</small>
                    <b>{signed(result[side].price)}</b>
                    <small className="soccer-book">{result[side].book}</small>
                    <small className="soccer-pct">{pct(result.fair[side])}</small>
                  </span>
                ))}
                <Quoted at={result.observedAt} />
              </dd>
            ) : (
              <dd className="soccer-none">No recent quote</dd>
            )}
          </div>
          <div>
            <dt>
              Goals
              {total ? <Books n={total.books} /> : null}
            </dt>
            {total ? (
              <dd className="soccer-total">
                {(
                  [
                    ["Over", total.over],
                    ["Under", total.under],
                  ] as const
                ).map(([label, q]) => (
                  <span key={label}>
                    <small>
                      {label} {total.line}
                    </small>
                    <b>{signed(q.price)}</b>
                    <small className="soccer-book">{q.book}</small>
                  </span>
                ))}
                <Quoted at={total.observedAt} />
              </dd>
            ) : (
              <dd className="soccer-none">No recent quote</dd>
            )}
          </div>
        </dl>
      ) : null}
      {state === "upcoming" && !game.start_time_tbd ? (
        access && propState !== "ready" ? (
          <p role="status" className="soccer-props-none">
            {propState === "error" ? "Player prices could not load." : "Loading player prices…"}
          </p>
        ) : access && (props.scorers.length || props.shots.length || props.assists.length || props.combined.length) ? (
          <Props props={props} game={game} league={league} />
        ) : (
          league === "eng.1" ? <PropsPreview start={game.start_time} now={now} member={access} /> :
            access ? <p className="soccer-props-none">No recent player quotes in this competition for this match.</p> : null
        )
      ) : null}
  </>;
}

function Books({ n }: { n: number }) {
  return <small>{n > 1 ? `Best of ${n} books` : "1 book"}</small>;
}

function Quoted({ at }: { at: string }) {
  return (
    <small className="soccer-quoted">
      Quoted <time dateTime={at}>{quotedAt.format(new Date(at))} ET</time>
    </small>
  );
}

/**
 * Before prices are on file (or for visitors): which player markets are coming, from which books
 * and when. Carries no prices, so nothing members-only reaches visitors.
 */
function PropsPreview({ start, now, member }: { start: string; now: number; member: boolean }) {
  const eta = propsEta(start, now);
  return (
    <div className="soccer-props-preview">
      <p className="soccer-props-head">
        <b>Player props</b>
        <span className="soccer-props-badge">{member ? "No quotes" : "Members"}</span>
      </p>
      <ul className="soccer-props-markets" aria-label="Player prop markets">
        <li>Anytime goalscorer</li>
        <li>Assists when available</li>
        <li>Shots on target</li>
      </ul>
      <p className="soccer-props-none">
        {member
          ? eta.state === "scheduled"
            ? <>First check around <time dateTime={new Date(eta.at).toISOString()}>{quotedAt.format(new Date(eta.at))} ET</time>, the day before kickoff, and refresh in the last three hours.</>
            : "No recent player prices available."
          : "Members see the best price across books for every player."}{" "}
        From {PROP_BOOKS.join(", ")}.
      </p>
    </div>
  );
}

/** Best price per player across books, favourites first; one book quoting is still shown. */
function Props({
  props,
  game,
  league = "eng.1",
}: {
  props: ReturnType<typeof matchProps>;
  game: SportGame;
  league?: Competition;
}) {
  const { scorers, shots, assists, combined } = props;
  const [opened, setOpened] = useState(false);
  const epl = league === "eng.1";
  const eplLog = usePlayerLog(game.id, opened && epl);
  const otherLog = useCompetitionPlayerLog(league, game, opened && !epl);
  const log = epl ? eplLog : otherLog;
  return (
    <details className="soccer-props" onToggle={e=>setOpened(e.currentTarget.open)}>
      <summary>
        <span>
          Player props
          <small>
            {scorers.length ? `${scorers.length} scorers` : ""}
            {scorers.length && shots.length ? " · " : ""}
            {shots.length ? `${shots.length} shots lines` : ""}
            {assists.length && (scorers.length || shots.length) ? " · " : ""}
            {assists.length ? `${assists.length} assist lines` : ""}
            {combined.length && (scorers.length || shots.length || assists.length) ? " · " : ""}
            {combined.length ? `${combined.length} score or assist` : ""}
          </small>
        </span>
        <span className="soccer-props-action">
          <span>Expand</span>
          <span>Collapse</span>
          <ChevronDown size={16} aria-hidden="true" />
        </span>
      </summary>
      <History.Provider value={log}>
      {opened ? <p className="soccer-none">{!log ? "Loading appearance history…" : log.some(g=>g.players?.length) ? "ESPN · L5 counts hits at this line in five appearances. Missing or ambiguous records stay blank." : "Verified appearance history unavailable."}</p> : null}
      {scorers.length ? (
        <PropList title="Anytime goalscorer" market="goals" rows={scorers} game={game} league={league} />
      ) : null}
      {combined.length ? (
        <PropList title="Score or Assist · PropLine" market="combined" rows={combined} game={game} league={league} />
      ) : null}
      {assists.length ? (
        <PropList title="Player assists" market="assists" rows={assists} game={game} league={league} />
      ) : null}
      {shots.length ? (
        <PropList title="Shots on target" market="shots" rows={shots} game={game} league={league} />
      ) : null}
      </History.Provider>
    </details>
  );
}

function PropList({
  market,
  title,
  rows,
  game,
  league,
}: {
  title: string;
  market: Market;
  rows: PropRow[];
  game: SportGame;
  league: Competition;
}) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, SHOWN);
  return (
    <div className="soccer-prop-list">
      <h3>{title}</h3>
      <ol>
        {list.map((r) => (
          <PropItem market={market} key={`${r.player}|${r.line}`} r={r} game={game} league={league} />
        ))}
      </ol>
      {rows.length > SHOWN ? (
        <button type="button" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `All ${rows.length}`}
        </button>
      ) : null}
    </div>
  );
}

/** One player: face, name and line, then the best price with its book, book count and quote time. */
function PropItem({ r, game, market, league }: { market: Market; r: PropRow; game: SportGame; league: Competition }) {
  const face = useMemo(() => playerFace(r.player, game), [r.player, game]);
  const { data } = useSoccerLineups(game.provider_id, game.start_time, undefined, league);
  const status = lineupStatus(r.player, data, face.who?.side ?? null);
  return (
    <li>
      <div className="epl-prop-top">
      <PlayerAvatar player={r.player} photo={face.photo} club={face.club} />
      <span className="soccer-prop-who">
        <b>
          {r.player}
          {r.line !== null ? <small> {Math.ceil(r.line)}+</small> : null}{" "}
          <LineupTag status={status} />
        </b>
        <small>
          {face.who ? `${face.who.abbr} · ` : ""}
          {r.best.book}
          {r.quotes.length > 1 ? ` · best of ${r.quotes.length}` : ""} ·{" "}
          <time dateTime={r.best.observedAt}>
            {quotedAt.format(new Date(r.best.observedAt))}
          </time>
        </small>
      </span>
      <span className="soccer-prop-price">
        <b>{signed(r.best.price)}</b>
        <small>Book {pct(r.implied)}</small>
      </span>
      </div>
      <PlayerHistory r={r} game={game} market={market} lineups={data}
        leagueName={league === "eng.1" ? "EPL" : competitions.find(([id]) => id === league)?.[1] ?? "competition"}
        allCompetitions={["eng.fa", "ita.coppa_italia", "uefa.champions", "uefa.europa"].includes(league)} />
    </li>
  );
}
