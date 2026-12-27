"use client";
import { gameStartLabel } from "@/components/game-start-label";
import MembersOnly from "./members-only";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CloudSun,
  Activity,
  Sun,
  Cloud,
  CloudRain,
  CloudSnow,
  CloudLightning,
  CloudFog,
  Wind,
  Droplets,
  House,
} from "lucide-react";
import { finalLine, storedFinalState, pregameTotal } from "@/lib/nfl-finals";
import type { LiveGame } from "@/lib/live-scores";
import { nflDeskScore, nflWeekScoreWindow, nflDeskStripScore, nflWeekHeld, isNflWeekCoverage, mergeNflWeekCoverage, type NflWeekCoverage } from "@/lib/nfl-week-scores";
import {
  searchMatchup,
  type MatchupAnalysis,
  type MatchupGame,
} from "@/lib/matchups";
import { readWeather, weatherText, weatherBriefing, weatherSky, rainChance, type Sky, type WeatherRead } from "@/lib/nfl-weather";
import { researchFacts } from "@/lib/research-facts";
import { memberResearchText } from "@/lib/game-research";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import type { Desk } from "@/lib/domain";
import {
  snapshot,
  fixture,
  weekly,
  weatherWindow,
  code,
  matchup,
  type Stored,
  type Board,
} from "@/lib/nfl-slate";
import LiveNow from "./sport/live-now";
import TeamLogo from "./team-logo";
import HomeGameList from "./home-game-list";
import NflIncentives from "./contract-intel/nfl-incentives";
import SectionBoundary from "./section-boundary";
import NflSheet from "./nfl-sheet";
import DeskResearchSection from "./research/desk-research-section";
import ResearchMembersNote from "./research/research-members-note";
import s from "./nfl-slate.module.css";

const date = (at: number | string) =>
  new Date(at).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
const kick = (g: MatchupGame) =>
  g.kickoff_tbd ? "Kickoff TBD" : gameStartLabel(g.kickoff, true);

// Replaces HomeGameList's batched moneyline read in the framed view.
// Pull only the desk fields and use a bounded lookback in the same request.
function useBoardState(ids: string, history = "") {
  const key = ids + "|" + history;
  const [state, setState] = useState<{key: string; rows: Stored[]; ready: boolean}>({key, rows: [], ready: false});
  const setRows = (rows: Stored[], ready = false) => setState({key, rows, ready});
  const fail = () => setState(prior => ({key, rows: prior.key === key ? prior.rows : [], ready: false}));
  useEffect(() => {
    setRows([]);
    if (!ids) return;
    let generation = 0,
      live = true;
    async function refresh() {
      if (!live || document.hidden) return;
      const n = ++generation;
      try {
        const session = (await supabase.auth.getSession()).data.session;
        if (!live || n !== generation) return;
        if (!session) {
          setRows([]);
          return;
        }
        if (history) {
          const { data, error } = await supabase
            .from("source_observations")
            .select("game_id,kind,source,recorded_at,observed_at,payload")
            .in("game_id", ids.split(","))
            .or(history)
            .order("recorded_at", { ascending: false })
            .limit(1000);
          if (live && n === generation) error || !Array.isArray(data) ? fail() : setRows(data, true);
          return;
        }
        const { data, error } = await supabase
          .from("source_observations")
          .select("game_id,kind,source,recorded_at,observed_at,payload")
          .in("game_id", ids.split(","))
          .or(
            `kind.eq.injury,and(kind.eq.odds,recorded_at.gte.${new Date(Date.now() - 6 * 3600000).toISOString()},payload->>book.eq.FanDuel,payload->>market.in.(h2h,spreads,totals))`,
          )
          .gte("recorded_at", new Date(Date.now() - 48 * 3600000).toISOString())
          .order("recorded_at", { ascending: false })
          .limit(1000);
        if (live && n === generation) error || !Array.isArray(data) ? fail() : setRows(data, true);
      } catch {
        if (live && n === generation) fail();
      }
    }
    void refresh();
    const stop = onUserChange(() => {
      generation++;
      setRows([]);
      setTimeout(refresh, 0);
    });
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ids, history]);
  return state.key === key ? state : {key, rows: [], ready: false};
}
function useBoard(ids: string, history = "") { return useBoardState(ids, history).rows; }

/** Public terminal scores only, separate from protected source observations. */
function useWeekFinals(week: number) {
  const [state, setState] = useState<NflWeekCoverage & {week: number; ready: boolean}>({week, games: [], holds: [], ready: false});
  useEffect(() => {
    let active = true;
    let polling = false;
    let controller: AbortController | undefined;
    async function load() {
      if (polling || !active || document.hidden) return;
      polling = true;
      controller = new AbortController();
      const timer = setTimeout(() => controller?.abort(), 12000);
      try {
        const response = await fetch("/api/live?sport=nfl&scope=week", {signal: controller.signal});
        const data = await response.json();
        if (active && response.ok && !data.disabled && data.sport === "nfl" && data.scope === "week" && data.weekStart === week && isNflWeekCoverage(data)) {
          setState(prior => ({week, ...mergeNflWeekCoverage(prior.week === week ? prior : {games: [], holds: []}, data), ready: true}));
        } else if (active) setState(prior => ({week, games: prior.week === week ? prior.games : [], holds: prior.week === week ? prior.holds : [], ready: false}));
      } catch { if (active) setState(prior => ({week, games: prior.week === week ? prior.games : [], holds: prior.week === week ? prior.holds : [], ready: false})); }
      finally { clearTimeout(timer); polling = false; }
    }
    void load();
    const timer = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => {active = false; controller?.abort(); clearInterval(timer); window.removeEventListener("focus", load);};
  }, [week]);
  return state.week === week ? state : {week, games: [], holds: [], ready: false};
}

export default function NflSlate({
  desk,
  member,
  accessKnown = true,
  query,
}: {
  desk: Desk;
  member: boolean;
  /** False while membership is still being checked: show neither research nor the members note. */
  accessKnown?: boolean;
  query: string;
}) {
  const params = useSearchParams();
  const rail = useRef<HTMLDivElement>(null);
  const [scores, setScores] = useState<LiveGame[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const slug = params.get("game");
  const now = Date.now();
  const slate = weekly(desk.games, now, slug);
  const weekFinals = useWeekFinals(nflWeekScoreWindow(now).from);
  const rows = useBoard(
    member
      ? slate
          .map((g) => g.id)
          .sort()
          .join(",")
      : "",
  );
  // Separate budget so odds and injuries cannot push Thursday finals out.
  const started = member
    ? slate.filter(
        (g) =>
          !g.kickoff_tbd &&
          Date.parse(g.kickoff) <= now &&
          /^[a-f0-9-]{36}$/i.test(g.id),
      )
    : [];
  const finalBoard = useBoardState(
    started.map((g) => g.id).join(","),
    [
      "kind.eq.score",
      ...started.map(
        (g) =>
          `and(game_id.eq.${g.id},kind.eq.odds,payload->>market.eq.totals,payload->>book.eq.FanDuel,recorded_at.gte.${new Date(Date.parse(g.kickoff) - 21600000).toISOString()},recorded_at.lt.${new Date(g.kickoff).toISOString()})`,
      ),
    ].join(","),
  );
  const finalRows = finalBoard.rows;
  const games = slate.map((game) => {
    const stored = storedFinalState(game, finalRows);
    const hasStarted = !game.kickoff_tbd && Date.parse(game.kickoff) <= now;
    const needsStored = member && started.some(g => g.id === game.id);
    const blocked = hasStarted && ((needsStored && (!finalBoard.ready || stored.kind === "conflict" || stored.kind === "retracted")) || ((!weekFinals.ready || nflWeekHeld(game, weekFinals.holds, scores ?? [], now)) && stored.kind !== "verified"));
    const lastVerified = blocked && stored.kind !== "conflict" && stored.kind !== "retracted" ? (needsStored && stored.kind === "verified" ? stored.score : undefined) : undefined;
    const score = nflDeskScore(game, weekFinals.games, scores ?? [],
      needsStored && finalBoard.ready && stored.kind === "verified" ? stored.score : undefined, now, blocked, weekFinals.holds);
    return {
      game,
      board: snapshot(game, rows, now),
      score,
      blocked,
      lastVerified: finalLine(lastVerified)?.label,
      result: finalLine(score, member ? pregameTotal(game, finalRows) : undefined),
    };
  });
  const filtered = games.filter(
    ({ game }) =>
      searchMatchup(game, query) ||
      matchup(game).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const active =
    filtered.find((x) => x.game.slug === slug) ??
    filtered.find((x) => x.score?.state === "in") ??
    filtered.find((x) => Date.parse(x.game.kickoff) > now) ??
    filtered.at(-1);
  const g = active?.game;
  useEffect(() => {
    const el = rail.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (el && rail.current)
      rail.current.scrollLeft =
        el.offsetLeft - (rail.current.clientWidth - el.offsetWidth) / 2;
  }, [g?.id]);
  useEffect(() => {
    if (slug && g?.slug === slug && window.location.hash === "#home-games")
      // Pregame member props sit in the game card; otherwise the sheet
      // carries the full board and the Game Room link. Membership resolves
      // after the first render, so decide again then: the props replace a
      // sheet opened while access was still loading.
      requestAnimationFrame(() => {
        const props = document.getElementById("home-game-" + slug);
        if (props) {
          setExpanded(false);
          props.scrollIntoView({ block: "start" });
        } else setExpanded(true);
      });
  }, [slug, g?.slug, member]);
  function select(game: MatchupGame) {
    const url = new URL(window.location.href);
    url.searchParams.set("game", game.slug);
    url.hash = "";
    window.history.replaceState(null, "", url);
  }
  const weatherSlate = weatherWindow(slate, now);
  const weatherRows = useBoard(member ? weatherSlate.map(game=>game.id).sort().join(",") : "", "kind.eq.weather");
  const historicalWeatherRows = useBoard(member && g && !weatherSlate.some(game=>game.id===g.id) ? g.id : "", "kind.eq.weather");
  const kickoffWeather = g ? readWeather(g, [...weatherRows,...historicalWeatherRows], now) : undefined;
  // A weather row must be selectable in the same filtered slate as the matchup rail.
  // Keep the full-slate weather read stable while users type in the search box.
  const weatherCoverage = weatherWindow(filtered.map(({ game }) => game), now)
    .map((game) => ({ game, weather: readWeather(game, weatherRows, now) }));
  const a: MatchupAnalysis | undefined = member
    ? desk.analyses.find((x) => x.game_id === g?.id)
    : undefined;
  const market = member
    ? desk.markets.find((x) => x.game_id === g?.id && x.kind === "current")
    : undefined;
  const live =
    active?.score && active.score.state !== "pre" ? active?.score : undefined;
  return (
    <>
      <section
        className={s.strip}
        aria-label="Weekly matchups"
        data-no-tab-swipe
      >
        <button
          aria-label="Previous matchups"
          onClick={() =>
            rail.current?.scrollBy({ left: -340, behavior: "smooth" })
          }
        >
          <ChevronLeft />
        </button>
        <div ref={rail}>
          {filtered.map(({ game, score, board, result, blocked, lastVerified }) => (
            <button
              type="button"
              key={game.id}
              aria-label={
                game.away_team + " at " + game.home_team + " · " + kick(game)
              }
              data-finished={score?.state === "post"}
              aria-pressed={g?.id === game.id}
              onClick={() => select(game)}
            >
              <small>
                {game.week ? "Week " + game.week : "NFL"}{" "}
                <b
                  className={score && score.state !== "pre" ? "game-phase" : undefined}
                  data-live={score?.state === "in"}
                >
                  {blocked ? "Result unavailable" : score?.state === "in"
                    ? "LIVE"
                    : score?.state === "post"
                      ? "Final"
                      : game.id === g?.id
                        ? "Selected"
                        : ""}
                </b>
              </small>
              <strong>
                <TeamLogo team={game.away_team} size={23} />
                {code(game.away_team)} <span>@</span>{" "}
                <TeamLogo team={game.home_team} size={23} />
                {code(game.home_team)}
              </strong>
              <span>
                {blocked ? (lastVerified ? `Last verified ${lastVerified} · source unavailable` : "Score verification unavailable") : result ? (
                  <b
                    title={result.grade ? "Away–home · last stored FanDuel pregame total" : "Away–home · final score"}
                    style={{
                      color:
                        result.grade === "Over"
                          ? "#55e6a3"
                          : result.grade === "Under"
                            ? "#ff858d"
                            : "#fff8f0",
                    }}
                  >
                    {result.label}
                  </b>
                ) : score && score.state !== "pre" ? (
                  score.detail
                ) : (
                  <span className="game-phase">{kick(game)}</span>
                )}{" "}
                {!blocked && board.spreads && (!score || score.state === "pre") && (
                  <>
                    {" "}
                    · {code(game.away_team)}{" "}
                    {signed(board.spreads.first.point!)}
                  </>
                )}
              </span>
            </button>
          ))}
          {!g && (
            <p role="status">
              {query ? "No matching games." : "No games scheduled this week."}
            </p>
          )}
        </div>
        <button
          aria-label="Next matchups"
          onClick={() =>
            rail.current?.scrollBy({ left: 340, behavior: "smooth" })
          }
        >
          <ChevronRight />
        </button>
      </section>
      {member && weatherCoverage.length>0 && <details className={s.weatherSlate}>
        <summary><CloudSun size={17} aria-hidden="true" /> <strong>Game-day weather</strong><span>{weatherCoverage.filter(x=>x.weather.state==="forecast").length} forecast · {weatherCoverage.filter(x=>x.weather.state==="indoor").length} indoor · {weatherCoverage.filter(x=>x.weather.state==="missing"||x.weather.state==="stale").length} unverified</span></summary>
        <p>Next 36 hours{query.trim() ? " · matching games" : ""} · NWS kickoff forecasts, not actual field conditions. Missing or stale coverage is never treated as favorable.</p>
        <div className={s.weatherSlateRows}>{weatherCoverage.map(({game,weather})=><button key={game.id} type="button" onClick={()=>select(game)} aria-pressed={g?.id===game.id}><strong>{matchup(game)}</strong><small>{kick(game)}</small><span>{weather.state==="forecast"?weatherText(weather):weather.state==="indoor"?"Listed indoor":weather.state==="stale"?"Stale forecast":"Not verified"}</span></button>)}</div>
      </details>}
      {g && active && (
        <div className={s.grid}>
          <div className={s.hero}>
            {member ? (
              <SectionBoundary name="NFL tracker">
                <NflIncentives selected={g} />
              </SectionBoundary>
            ) : (
              <Card title="NFL Player Incentive Tracker">
                <MembersOnly title="Contract incentives, live">
                  Every verified incentive for this game&rsquo;s players, with
                  the target and how close each one is.
                </MembersOnly>
              </Card>
            )}
          </div>
          <Card area="versus" title={"Head-to-head · " + matchup(g)}>
            <div className={s.duel}>
              {[g.away_team, g.home_team].map((team, i) => (
                <div key={team}>
                  <TeamLogo team={team} size={48} />
                  <strong>{team}</strong>
                  {live && <b>{i ? live.home.score : live.away.score}</b>}
                </div>
              ))}
            </div>
            <p className={s.center}>{active.blocked ? (active.lastVerified ? `Last verified ${active.lastVerified} · source unavailable` : "Score verification unavailable") : live?.detail || kick(g)}</p>
            {active.board.h2h && !live && !active.blocked && (
              <Split game={g} quote={active.board.h2h} />
            )}
            {/* Published player props sit right under the matchup pregame. */}
            {member &&
            !live &&
            !g.kickoff_tbd &&
            Date.parse(g.kickoff) > now ? (
              <div>
                {kickoffWeather && <KickoffWeather weather={kickoffWeather} kickoff={g.kickoff} />}
                <p className={s.center}>Published research · historical form is not matchup confidence. Tap each player for the scouting case and risks.</p>
                <HomeGameList key={"props" + g.id} games={[g]} focused embedded scoutingInjuries={active.board.injuries} />
              </div>
            ) : (
              <Link href={"/matchups/" + g.slug}>
                Game research &amp; Game Room →
              </Link>
            )}
          </Card>
          <Card area="book" title={"Book lines & projections"}>
            <Prices
              game={g}
              board={active.board}
              analysis={a}
              market={market}
              live={!!live || active.blocked}
            />
            <button
              className={s.more}
              onClick={() => setExpanded(true)}
              aria-haspopup="dialog"
            >
              All markets <ChevronDown size={16} />
            </button>
          </Card>
          <TeamFacts key={"teams" + g.id} game={g} analysis={a} />
          <Conditions key={g.id} game={g} analysis={a} board={active.board} kickoffWeather={member && (live || g.kickoff_tbd || Date.parse(g.kickoff) <= now) ? kickoffWeather : undefined} />
          {expanded && (
            <NflSheet
              title={matchup(g) + " · Markets"}
              close={() => {
                setExpanded(false);
                if (location.hash === "#home-games")
                  history.replaceState(
                    null,
                    "",
                    location.pathname + location.search,
                  );
              }}
            >
              <Prices
                game={g}
                board={active.board}
                analysis={a}
                market={market}
                live={!!live || active.blocked}
                full
              />
              <Link href={"/matchups/" + g.slug}>Open Game Room →</Link>
            </NflSheet>
          )}
        </div>
      )}
      {member
        ? g && <DeskResearchSection game={{ id: g.id, label: matchup(g) }} />
        : accessKnown && <ResearchMembersNote sport="nfl" />}
      <SectionBoundary name="Live scores">
        <LiveNow
          sport="nfl"
          ours={slate.map((x) => ({
            ...fixture(x),
            href: "/matchups/" + x.slug,
          }))}
          filterScore={(candidate) => nflDeskStripScore(candidate, weekFinals.holds, games, now)}
          onScores={setScores}
        />
      </SectionBoundary>
    </>
  );
}

function Card({
  title,
  area,
  children,
}: {
  title: ReactNode;
  area?: string;
  children: ReactNode;
}) {
  return (
    <section className={s.card} style={{ gridArea: area }}>
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}
function Split({
  game,
  quote,
}: {
  game: MatchupGame;
  quote: NonNullable<Board["h2h"]>;
}) {
  const away = Math.round(quote.split.away.probability * 100);
  return (
    <div className={s.split}>
      <span>FanDuel · no-vig win probability</span>
      <i
        style={{
          background:
            "linear-gradient(90deg,var(--desk-meta) " +
            away +
            "%,#f6c253 " +
            away +
            "%)",
        }}
      />
      <div>
        <b>
          {code(game.away_team)} {away}%
        </b>
        <b>
          {100 - away}% {code(game.home_team)}
        </b>
      </div>
      <small>{date(quote.at)}</small>
    </div>
  );
}

function Prices({
  game: g,
  board: b,
  analysis: a,
  market: m,
  full,
  live,
}: {
  game: MatchupGame;
  board: Board;
  analysis?: MatchupAnalysis;
  market?: Desk["markets"][number];
  full?: boolean;
  live: boolean;
}) {
  const target = a?.intelligence?.targets?.[0];
  const has = b.h2h || b.spreads || b.totals;
  const spread = memberResearchText(a?.projections?.true_spread);
  const total = memberResearchText(a?.projections?.true_total);
  if (live || Date.parse(g.kickoff) <= Date.now())
    return (
      <Link href={"/matchups/" + g.slug}>
        Pregame closed · Open Game Room →
      </Link>
    );
  return (
    <div className={s.prices}>
      {has ? (
        <>
          <small>FanDuel · snapshots ET</small>
          {(["spreads", "h2h", "totals"] as const).map((k) => {
            const row = b[k];
            if (!row) return null;
            return (
              <div key={k}>
                <span>
                  {k === "spreads"
                    ? "Spread"
                    : k === "totals"
                      ? "Total"
                      : "Moneyline"}{" "}
                  <small>{date(row.at)}</small>
                </span>
                {[row.first, row.second].map((o) => (
                  <b key={o.name}>
                    {code(o.name)}{" "}
                    {o.point != null
                      ? k === "spreads"
                        ? signed(o.point)
                        : o.point
                      : ""}{" "}
                    {full || k === "h2h" ? signed(o.price) : ""}
                  </b>
                ))}
              </div>
            );
          })}
        </>
      ) : m ? (
        <p>
          {m.source} · {date(m.observed_at)}
          <br />
          {[m.spread, m.moneyline, m.total].filter(Boolean).join(" · ")}
        </p>
      ) : (
        <p>No recent book lines.</p>
      )}
      {(spread || total) && (
        <p>VQ projection · {[spread, total].filter(Boolean).join(" · ")}</p>
      )}
      {target && (
        <p>
          {target.status} · {target.selection}
        </p>
      )}
    </div>
  );
}
function facts(raw: unknown) {
  return researchFacts(raw)
    .flat()
    .filter((x) => x.kind === "text")
    .map((x) => [x.label, x.value].filter(Boolean).join(" "));
}
function TeamFacts({
  game: g,
  analysis: a,
}: {
  game: MatchupGame;
  analysis?: MatchupAnalysis;
}) {
  const lines = [
    ...facts(a?.intelligence?.teams),
    memberResearchText(a?.sections?.["Team Strength"]),
    memberResearchText(a?.sections?.["Team form"]),
  ].filter(Boolean);
  return (
    <Card
      area="teams"
      title={
        <>
          <Activity size={17} />
          {lines.length ? "Team stats" : "Matchup details"}
        </>
      }
    >
      {lines.length ? (
        <Notes rows={lines} />
      ) : (
        <div className={s.facts}>
          {[
            ["Away", g.away_team],
            ["Home", g.home_team],
            ["Slot", g.slot],
            ["Rest", g.rest_differential],
            ["Travel", g.travel],
            ["Division", g.division_game ? "Same division" : null],
          ].map(([k, v]) =>
            (typeof v === "string" && v.trim()) || typeof v === "number" ? (
              <div key={k}>
                <span>{k}</span>
                <b>{v}</b>
              </div>
            ) : null,
          )}
        </div>
      )}
    </Card>
  );
}
function Notes({ rows }: { rows: string[] }) {
  return (
    <>
      {rows.slice(0, 2).map((v, i) => (
        <p key={i}>{v}</p>
      ))}
      {rows.length > 2 && (
        <details>
          <summary>View {rows.length - 2} more</summary>
          {rows.slice(2).map((v, i) => (
            <p key={i}>{v}</p>
          ))}
        </details>
      )}
    </>
  );
}
const SKY: Record<Sky, typeof Sun> = { storm: CloudLightning, snow: CloudSnow, rain: CloudRain, fog: CloudFog, partly: CloudSun, sun: Sun, cloud: Cloud };
const hourLabel = (at: string) =>
  new Date(at).toLocaleTimeString("en-US", { hour: "numeric", timeZone: "America/New_York" });
/** Compact kickoff weather, like a phone weather tile: sky, temperature, wind and rain chance. */
function KickoffWeather({weather:w,kickoff}:{weather:WeatherRead;kickoff:string}) {
  const brief = weatherBriefing(w,kickoff);
  const p = w.period;
  const Icon = p ? SKY[weatherSky(p.shortForecast)] : w.state === "indoor" ? House : Cloud;
  const rain = p ? rainChance(p) : null;
  const badge = w.state === "stale" ? "Older forecast" : w.state === "indoor" ? "Indoor" : w.state === "missing" ? "Unavailable" : null;
  return <section aria-label="Kickoff weather" className={s.wx} data-state={w.state}>
    <div className={s.wxTop}><span>Kickoff weather</span>{badge && <em>{badge}</em>}</div>
    {p ? <>
      <div className={s.wxNow}>
        <Icon size={30} aria-hidden="true" />
        <b>{p.temperature}°<small>{p.temperatureUnit}</small></b>
        <span>{p.shortForecast}</span>
      </div>
      <div className={s.wxStats}>
        <span><Wind size={14} aria-hidden="true" /> {p.windSpeed}</span>
        {rain !== null && <span><Droplets size={14} aria-hidden="true" /> {rain}%</span>}
      </div>
      {brief.signals.length > 0 && <p className={s.wxFlag}>{brief.signals.map(x => /wind/i.test(x) ? "Wind up to 20+ mph" : "Rain or storms in the forecast").join(" · ")}</p>}
      {brief.periods.length > 1 && <div className={s.wxHours} aria-label="Kickoff to four hours after">
        {brief.periods.map(h => { const H = SKY[weatherSky(h.shortForecast)]; return <div key={h.startTime}><small>{hourLabel(h.startTime)}</small><H size={16} aria-label={h.shortForecast} /><b>{h.temperature}°</b></div>; })}
      </div>}
    </> : <p className={s.wxNote}><Icon size={18} aria-hidden="true" /> {w.state === "indoor" ? "Indoor stadium, so weather isn’t a factor." : w.note}</p>}
    {w.source && w.issuedAt && <a className={s.wxSource} href={w.source} target="_blank" rel="noreferrer">{w.state === "stale" ? "Older forecast, not current conditions · " : "Stadium forecast, not field conditions · "}NWS {date(w.issuedAt)}</a>}
  </section>;
}
function Conditions({
  game: g,
  analysis: a,
  board: b,
  kickoffWeather,
}: {
  game: MatchupGame;
  analysis?: MatchupAnalysis;
  board: Board;
  kickoffWeather?: WeatherRead;
}) {
  const weather = [
    ...facts(a?.intelligence?.weather),
    memberResearchText(a?.sections?.Weather),
  ].filter(Boolean);
  const injuries = b.injuries.length
    ? b.injuries.map((i) =>
        [i.team + " · " + i.player, i.position, i.status, i.reason, date(i.at)]
          .filter(Boolean)
          .join(" · "),
      )
    : [
        ...facts(a?.intelligence?.injuries),
        memberResearchText(a?.sections?.Injuries),
        memberResearchText(a?.sections?.Availability),
      ].filter(Boolean);
  return (
    <Card
      area="conditions"
      title={
        <>
          <CloudSun size={18} /> {weather.length ? "Weather" : "Venue"} &amp;
          injuries
        </>
      }
    >
      <strong>{g.venue}</strong>
      <p>{[g.roof, g.surface].filter(Boolean).join(" · ")}</p>
      {kickoffWeather && <KickoffWeather weather={kickoffWeather} kickoff={g.kickoff} />}
      <Notes rows={weather} />
      {injuries.length ? (
        <>
          <small>
            {b.injuries.length
              ? "Reported injuries · snapshot"
              : "Injury notes"}
          </small>
          <Notes rows={injuries} />
        </>
      ) : (
        <p>No recent injury report.</p>
      )}
    </Card>
  );
}


