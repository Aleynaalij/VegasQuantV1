"use client";
/**
 * Player prop page: one player tonight, every recorded game against a line, with window hit
 * rates, the market's no-vig view across books, teammate-out splits and teammate correlations.
 * Research, not picks. Members only, gated by membership_status like the Prop Finder.
 */
import { Fragment, useEffect, useMemo, useState } from "react";
import MembersOnly from "./members-only";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { noAccess, type Access } from "@/lib/membership";
import {
  loadCourt,
  loadFirstQuarters,
  loadSlate,
  type Court,
  type Slate,
} from "@/lib/nba-tonight";
import { lineHistory } from "@/lib/nba-court";
import { gameHubPath } from "@/lib/game-hub-path";
import { PlayerCourt } from "./nba-player-court";
import { FollowButton, useFollowed } from "./nba-follow";
import { nbaNickname, nbaWhen } from "@/lib/nba-home";
import { buildPropRows } from "@/lib/nba-props";
import {
  nameKey,
  type BookMarket,
  type BookQuote,
} from "@/lib/nba-research-tab";
import { teammateSplitsBy, rate } from "@/lib/nba-teammate";
import {
  SCOPES,
  SMALL_SAMPLE,
  WINDOWS,
  athleteByName,
  chartGames,
  consensus,
  correlations,
  edgeRead,
  firstQuarterLine,
  isScope,
  isStat,
  mainQuote,
  quoteAge,
  rateOf,
  referenceLine,
  seasonAverage,
  statInfo,
  statValue,
  trendNote,
  scopeStats,
  windowGames,
  type PeriodRow,
  type Scope,
  type StatKey,
  type Window,
} from "@/lib/nba-player-prop";
import { Headshot } from "./nba-props-board";
import "@/app/nba-player-prop.css";

const odds = (p: number | null | undefined) =>
  p == null ? "—" : p > 0 ? `+${p}` : `${p}`;
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const shortDay = (iso: string | null) =>
  iso ? nbaWhen(iso, { month: "numeric", day: "numeric" }) : "";
const time = (iso: string) =>
  nbaWhen(iso, { hour: "numeric", minute: "2-digit" });

export default function NbaPlayerProp() {
  const params = useSearchParams();
  const gameId = params.get("game");
  // A Game Room price card names the player; the slate resolves the name to one athlete.
  const named = params.get("player");
  // membership_status, as the Prop Finder reads it: null while checking.
  const [access, setAccess] = useState<Access | null>(null);
  const [slate, setSlate] = useState<Slate | null>(null);
  const athlete =
    params.get("athlete") ||
    (named && slate ? resolveNamed(slate, gameId, named) : null);
  const [error, setError] = useState("");
  // His recorded first quarters: null while loading, [] when none are recorded yet.
  const [quarters, setQuarters] = useState<PeriodRow[] | null>(null);
  // His shot chart, on/off and league pace: null while loading or when it could not load.
  const [court, setCourt] = useState<Court | null>(null);
  const allowed = access?.allowed === true || access?.admin === true;

  useEffect(() => {
    let live = true;
    const check = () =>
      supabase
        .rpc("membership_status")
        .then(
          (a) => live && setAccess(a.error ? noAccess : (a.data as Access)),
        );
    void check();
    // A sign-in or sign-out drops everything shown for the previous account and checks again.
    const stop = onUserChange(() => {
      setAccess(null);
      setSlate(null);
      setQuarters(null);
      setCourt(null);
      void check();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (!allowed || !athlete) return;
    let live = true;
    setQuarters(null);
    loadFirstQuarters(athlete)
      .then((q) => live && setQuarters(q))
      .catch(() => live && setQuarters([]));
    return () => {
      live = false;
    };
  }, [allowed, athlete]);

  const season = slate?.games.find((g) => g.id === gameId)?.season ?? null;
  useEffect(() => {
    if (!allowed || !athlete || !slate) return;
    let live = true;
    setCourt(null);
    loadCourt(athlete, season)
      .then((c) => live && setCourt(c))
      .catch(() => live && setCourt(null));
    return () => {
      live = false;
    };
  }, [allowed, athlete, season, slate]);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    setError("");
    loadSlate(true, gameId || undefined)
      .then((s) => live && setSlate(s))
      .catch(
        () =>
          live &&
          setError("Tonight's slate could not load. Retry in a moment."),
      );
    return () => {
      live = false;
    };
  }, [allowed, gameId]);

  if (access === null) return <p role="status">Checking access…</p>;
  if (!allowed)
    return (
      <div className="pp">
        <Link className="pp-back" href="/nba?tab=props">
          ← Prop Finder
        </Link>
        <MembersOnly
          title="Player prop pages"
          columns={["Game", "Line", "Result", "Hit rate"]}
        >
          Every recorded game against the line, hit rates by window, first
          quarters and the books&rsquo; prices.
        </MembersOnly>
      </div>
    );
  if (error) return <p className="notice">{error}</p>;
  if (!slate) return <p role="status">Loading tonight’s slate…</p>;
  if (gameId && named && !athlete)
    return (
      <div className="pp">
        <Link className="pp-back" href={gameHubPath("nba", gameId, "props")}>
          ← Game Room
        </Link>
        <p className="notice">
          {named} could not be matched to one player in this game, so no
          research is shown. <Link href="/nba/props/player">Pick a player</Link>
        </p>
      </div>
    );
  if (!gameId || !athlete) return <Picker slate={slate} />;
  const s = params.get("stat");
  const sc = params.get("scope");
  return (
    <PlayerPropView
      slate={slate}
      gameId={gameId}
      athlete={athlete}
      initialStat={isStat(s) ? s : "pts"}
      initialScope={isScope(sc) ? sc : "game"}
      quarters={quarters}
      court={court}
      follow
      now={Date.now()}
    />
  );
}

function resolveNamed(slate: Slate, gameId: string | null, name: string) {
  const game = slate.games.find((g) => g.id === gameId);
  return game
    ? athleteByName(slate.lines, [game.home_team, game.away_team], name)
    : null;
}

/** One player's page from a loaded slate (the design preview renders it with synthetic data). */
export function PlayerPropView({
  slate,
  gameId,
  athlete,
  initialStat = "pts",
  initialScope = "game",
  quarters = null,
  court = null,
  follow = false,
  now,
}: {
  slate: Slate;
  gameId: string;
  athlete: string;
  initialStat?: StatKey;
  initialScope?: Scope;
  /** His recorded first quarters for the 1Q tab: null while loading, [] when none yet. */
  quarters?: PeriodRow[] | null;
  /** His shot chart, on/off and league pace: null while loading. */
  court?: Court | null;
  /** Show the save-player button (needs a signed-in member; off in the design preview). */
  follow?: boolean;
  /** Clock for quote freshness in the projection row. */
  now: number;
}) {
  const [scope, setScope] = useState<Scope>(initialScope);
  const [picked, setStat] = useState<StatKey>(initialStat);
  // 3s are full game only: the 1Q tab shows points instead.
  const stat: StatKey = scope === "q1" && picked === "tpm" ? "pts" : picked;
  const [win, setWin] = useState<Window>("l20");
  // A line the reader moved, per scope and stat; cleared to fall back to the book or reference line.
  const [moved, setMoved] = useState<Record<string, number>>({});
  const key = `${scope}:${stat}`;

  const view = useMemo(() => {
    const game = slate.games.find((g) => g.id === gameId);
    const full = slate.lines.find((l) => l.athlete_id === athlete);
    if (!game || !full) return null;
    // On the 1Q tab every number below reads his first quarters; no 1Q book line is collected.
    const player =
      scope === "q1" ? firstQuarterLine(full, quarters || []) : full;
    const home = player.team === game.home_team;
    const opponent = {
      name: home ? game.away_team : game.home_team,
      abbr: home ? game.away_abbreviation : game.home_abbreviation,
    };
    const info = statInfo(stat);
    const market = scope === "game" ? info.market : null;
    const trends = slate.trends.get(game.id) || [];
    const trend = market
      ? trends.find(
          (t) => t.athlete_id === player.athlete_id && t.market === market,
        ) || null
      : null;
    const quotes: BookQuote<BookMarket>[] =
      (trend || market === "player_points" || market === "player_rebounds"
        ? slate.quotes.get(game.id)
        : slate.extraQuotes?.get(game.id)) || [];
    // The book line he opens on: FanDuel's trend row for points and rebounds, else the main quote.
    const main: BookQuote<BookMarket> | null = trend
      ? { ...trend, book: "FanDuel" }
      : market
        ? mainQuote(quotes, player.player, market)
        : null;
    const reference = referenceLine(chartGames(player, stat, 0));
    const line = moved[key] ?? main?.line ?? reference ?? 0.5;
    const atBook = main != null && line === main.line;
    const games = chartGames(player, stat, line);
    const rates = Object.fromEntries(
      WINDOWS.map((w) => [w.key, rateOf(windowGames(games, w.key, opponent))]),
    ) as Record<Window, ReturnType<typeof rateOf>>;
    const fair = market ? consensus(quotes, player.player, market, line) : null;
    const books = market
      ? quotes
          .filter(
            (q) =>
              q.market === market &&
              q.line === line &&
              nameKey(q.player) === nameKey(player.player),
          )
          .sort((a, b) => a.book.localeCompare(b.book))
      : [];
    const row =
      atBook && trend
        ? buildPropRows(slate, now).find(
            (r) =>
              r.player.athlete_id === player.athlete_id &&
              r.trend.market === market &&
              r.trend.line === line &&
              r.game.id === game.id,
          ) || null
        : null;
    return {
      game,
      player,
      home,
      opponent,
      info,
      market,
      trend,
      main,
      reference,
      line,
      atBook,
      games,
      shown: windowGames(games, win, opponent),
      rates,
      avg: seasonAverage(games),
      fair,
      edge: edgeRead(rates.season, fair),
      books,
      row,
      note: trendNote(games),
      splits: teammateSplitsBy(
        player,
        slate.lines,
        slate.injuries.get(player.team) || [],
        (g) => statValue(g, stat),
        line,
      ),
      // Teammates' book lines are full game, so correlations are too.
      links:
        scope === "game"
          ? correlations(player, stat, line, slate.lines, trends)
          : [],
    };
  }, [slate, gameId, athlete, scope, quarters, stat, key, moved, win, now]);

  if (!view)
    return (
      <div className="pp">
        <p className="notice">
          That player isn’t on tonight’s slate.{" "}
          <Link href="/nba/props/player">Pick a player</Link>
        </p>
      </div>
    );

  const v = view;
  const q1 = scope === "q1";
  const unit = q1 ? `1Q ${v.info.short}` : v.info.short;
  const max = Math.max(v.line, ...v.shown.map((g) => g.value), 1) * 1.1;
  const bars = [...v.shown].reverse();
  const setLine = (n: number) =>
    setMoved((m) => ({ ...m, [key]: Math.max(0.5, Math.round(n * 2) / 2) }));

  return (
    <div className="pp">
      <nav className="pp-back-links" aria-label="Back">
        <Link className="pp-back" href={gameHubPath("nba", v.game.id, "props")}>
          ← Game Room
        </Link>
        <Link className="pp-back" href="/nba?tab=props">
          ← Prop Finder
        </Link>
      </nav>
      <header className="pp-head">
        <Headshot id={v.player.athlete_id} name={v.player.player} />
        <div>
          <p className="pp-kicker">Research, not picks</p>
          <h1>{v.player.player}</h1>
          <small>
            {nbaNickname(v.player.team)}
            {v.player.position ? ` · ${v.player.position}` : ""} ·{" "}
            {v.home ? "vs" : "@"} {nbaNickname(v.opponent.name)} ·{" "}
            {time(v.game.tipoff)} ET
          </small>
        </div>
      </header>
      {follow && (
        <FollowButton athlete={v.player.athlete_id} player={v.player.player} />
      )}

      <nav className="pp-scope" aria-label="Game or quarter">
        {SCOPES.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={s.key === scope}
            onClick={() => setScope(s.key)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <nav className="pp-chips" aria-label="Stat">
        {scopeStats(scope).map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={s.key === stat}
            onClick={() => setStat(s.key)}
          >
            {s.label}
          </button>
        ))}
      </nav>

      <section className="pp-tiles" aria-label="Summary">
        <div>
          <small>{q1 ? "1Q avg" : "Season avg"}</small>
          <strong>{v.avg ?? "—"}</strong>
          <span>{v.games.length} games</span>
        </div>
        <div>
          <small>{v.atBook ? `${v.main!.book} line` : "Reference line"}</small>
          <span className="pp-line">
            <button
              type="button"
              aria-label="Lower the line"
              onClick={() => setLine(v.line - 1)}
            >
              −
            </button>
            <strong>{v.line}</strong>
            <button
              type="button"
              aria-label="Raise the line"
              onClick={() => setLine(v.line + 1)}
            >
              +
            </button>
          </span>
          <span>
            {v.atBook ? (
              <>
                {`O ${odds(v.main!.over)} / U ${odds(v.main!.under)}`}
                <PriceAge observedAt={v.main!.observedAt} now={now} />
              </>
            ) : v.main ? (
              <button
                type="button"
                className="pp-reset"
                onClick={() =>
                  setMoved((m) => {
                    const next = { ...m };
                    delete next[key];
                    return next;
                  })
                }
              >
                Back to {v.main.book} {v.main.line}
              </button>
            ) : v.market ? (
              "No line collected tonight"
            ) : q1 ? (
              "No 1Q book line collected"
            ) : (
              "No book line collected for this stat"
            )}
          </span>
        </div>
        <div>
          <small>{q1 ? "1Q hit rate" : "Season hit rate"}</small>
          <strong>{v.rates.season ? `${v.rates.season.pct}%` : "—"}</strong>
          <span>
            {v.rates.season
              ? `${v.rates.season.hits} of ${v.rates.season.n} over`
              : "No games"}
          </span>
        </div>
        <div>
          <small>Market fair</small>
          <strong>{v.fair ? `${v.fair.fair}%` : "—"}</strong>
          <span>
            {v.fair
              ? `No-vig over, ${v.fair.books} book${v.fair.books === 1 ? "" : "s"}`
              : q1
                ? "No 1Q prices collected"
                : "No two-sided price at this line"}
          </span>
        </div>
      </section>

      {v.edge && (
        <p className={`pp-edge ${v.edge.gap >= 0 ? "pp-up" : "pp-down"}`}>
          He has cleared {v.line} in {v.edge.rate.pct}% of his games (
          {v.edge.rate.hits} of {v.edge.rate.n}); the books price the over at{" "}
          {v.edge.fair.fair}%. Gap: <b>{signed(v.edge.gap)} pts</b>.
          {v.edge.small ? ` Small sample: under ${SMALL_SAMPLE} games.` : ""} A
          hit rate beating the price is not, on its own, an edge: our season
          backtest found the no-vig price predicted better than hit rates.
        </p>
      )}

      {v.row?.estimate && !v.row.lateNews.length && (
        <p className="pp-proj">
          Our projection: <b>{v.row.estimate.projection}</b> {v.info.short}
          {v.row.minutes != null
            ? ` in ${v.row.minutes} projected minutes`
            : ""}
          {v.row.matchup
            ? ` · ${v.opponent.abbr || nbaNickname(v.opponent.name)} is ${v.row.matchup.label.toLowerCase()} on ${v.row.matchup.pos}s (rank ${v.row.matchup.rank} of ${v.row.matchup.of})`
            : ""}
          .
        </p>
      )}
      {v.row && v.row.lateNews.length > 0 && (
        <p className="pp-proj">
          Projection held: FanDuel pulled{" "}
          {v.row.lateNews.map((s) => s.player).join(", ")} while the injury
          report still lists them available.
        </p>
      )}

      <section className="pp-chart" aria-label={`${v.info.label} by game`}>
        <div
          className="pp-bars"
          role="img"
          aria-label={`${bars.filter((g) => g.over).length} of ${bars.length} shown games over ${v.line}`}
        >
          <i className="pp-mark" style={{ bottom: `${(v.line / max) * 100}%` }}>
            <span>{v.line}</span>
          </i>
          {bars.map((g, i) => (
            <span
              key={`${g.game ?? i}`}
              className={g.over ? "pp-over" : "pp-under"}
              style={{ height: `${Math.max(2, (g.value / max) * 100)}%` }}
              title={`${shortDay(g.at)} ${g.home ? "vs" : "@"} ${g.opp ?? ""}: ${g.value}${q1 ? " in the 1st quarter" : ` in ${Math.round(g.min)} min`}`}
            >
              <b>{g.value}</b>
            </span>
          ))}
        </div>
        <div className="pp-axis" aria-hidden="true">
          {bars.map((g, i) => (
            <span key={`${g.game ?? i}`}>
              {i % Math.max(1, Math.ceil(bars.length / 6)) === 0
                ? `${shortDay(g.at)} ${g.home ? "" : "@"}${g.opp ?? ""}`
                : ""}
            </span>
          ))}
        </div>
        {!bars.length && (
          <p className="pf-note">
            {q1 && quarters == null
              ? "Loading his first quarters…"
              : q1 && !v.games.length
                ? "No first quarters recorded for him yet. The nightly results job is filling in the season."
                : `No recorded games${win === "h2h" ? ` against ${nbaNickname(v.opponent.name)} this season` : ""}.`}
          </p>
        )}
      </section>

      <nav className="pp-windows" aria-label="Games shown">
        {WINDOWS.map((w) => {
          const r = v.rates[w.key];
          return (
            <button
              key={w.key}
              type="button"
              aria-pressed={w.key === win}
              onClick={() => setWin(w.key)}
            >
              <small>{w.label}</small>
              <strong>{r ? `${r.pct}%` : "—"}</strong>
              <span>{r ? `${r.hits}/${r.n}` : "0 games"}</span>
            </button>
          );
        })}
      </nav>

      {v.note && (
        <section className="pp-card">
          <h2>Recent trend</h2>
          <p>
            {v.note.recentAvg} {unit} over his last {v.note.recentN},{" "}
            {v.note.change === 0
              ? "level with"
              : v.note.change > 0
                ? `up ${v.note.change} from`
                : `down ${-v.note.change} from`}{" "}
            {v.note.priorAvg} in his {v.note.priorN} games before that. He
            cleared {v.line} in {v.note.recentHits} of the last {v.note.recentN}
            .
          </p>
        </section>
      )}

      {v.books.length > 0 && (
        <section className="pp-card">
          <h2>
            Books at {v.line} {v.info.short}
          </h2>
          <div className="pp-books">
            <span />
            <b>Over</b>
            <b>Under</b>
            <b>No-vig over</b>
            {v.books.map((b) => {
              const f =
                b.over != null && b.under != null
                  ? consensus([b], v.player.player, b.market, b.line)
                  : null;
              return (
                <Fragment key={b.book}>
                  <span>{b.book}</span>
                  <b>{odds(b.over)}</b>
                  <b>{odds(b.under)}</b>
                  <b>{f ? `${f.fair}%` : "—"}</b>
                </Fragment>
              );
            })}
          </div>
        </section>
      )}

      {v.splits.length > 0 && (
        <section className="pp-card">
          <h2>Teammates out tonight</h2>
          <ul className="pp-list">
            {v.splits.map((s) => (
              <li key={s.teammate}>
                <b>
                  {s.teammate} ({s.status}, {s.injury})
                </b>
                <span>
                  Without him: {s.without.avg} {unit}, {rate(s.without)}% over{" "}
                  {v.line} ({s.without.hits}/{s.without.n}) · with him:{" "}
                  {s.with.avg}, {rate(s.with)}% ({s.with.hits}/{s.with.n})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!q1 && (
        <section className="pp-card">
          <h2>
            When his {v.info.short} {v.line} hits
          </h2>
          {v.links.length ? (
            <ul className="pp-list">
              {v.links.map((c) => (
                <li key={`${c.athleteId}|${c.short}`}>
                  <b>
                    {c.teammate} over {c.line} {c.short}
                  </b>
                  <span>
                    {c.whenHit.pct}% ({c.whenHit.hits}/{c.whenHit.n}) when he
                    hits · {c.together.pct}% in all {c.together.n} shared games
                    ·{" "}
                    <em className={c.lift >= 0 ? "pp-up" : "pp-down"}>
                      {signed(c.lift)} pts
                    </em>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pf-note">
              No teammate with a line tonight shares enough games where he
              cleared {v.line}.
            </p>
          )}
        </section>
      )}

      {!q1 && (
        <PlayerCourt
          player={v.player.player}
          team={v.player.team}
          opponent={v.opponent.name}
          shots={court?.shots ?? null}
          onoff={court?.onoff ?? null}
          pace={court?.pace ?? null}
          history={
            v.main
              ? lineHistory(
                  slate.propRows?.get(v.game.id) || [],
                  v.player.player,
                  v.main.market,
                  v.main.book,
                  nameKey,
                )
              : []
          }
          historyLabel={v.main ? `${v.main.book} ${v.info.short}` : null}
        />
      )}

      <p className="pf-note">
        Recorded box scores this season and stored book quotes only. Hit rates
        describe the past; they are not win chances. Book lines are collected
        for points, rebounds, assists, threes and PRA (assists, threes and PRA
        close to tip-off only); other stats use a reference line you can move.
        {q1
          ? " First quarters come from ESPN play-by-play, kept only when every quarter adds up to the box score; no first-quarter book lines are collected."
          : ""}
      </p>
    </div>
  );
}

/** Without a player in the link: tonight's players with a book line, by game. */
function Picker({ slate }: { slate: Slate }) {
  if (!slate.games.length)
    return <p className="notice">No NBA games on tonight’s slate.</p>;
  return (
    <div className="pp">
      <Link className="pp-back" href="/nba?tab=props">
        ← Prop Finder
      </Link>
      <p className="pp-kicker">Research, not picks</p>
      <h1>Player props</h1>
      <SavedPlayers slate={slate} />
      {slate.games.map((g) => {
        const seen = new Set<string>();
        const players = (slate.trends.get(g.id) || [])
          .filter((t) => !seen.has(t.athlete_id) && seen.add(t.athlete_id))
          .sort((a, b) => a.player.localeCompare(b.player));
        return (
          <section key={g.id} className="pp-card">
            <h2>
              {nbaNickname(g.away_team)} @ {nbaNickname(g.home_team)} ·{" "}
              {time(g.tipoff)} ET
            </h2>
            {players.length ? (
              <div className="pp-pick">
                {players.map((t) => (
                  <Link
                    key={t.athlete_id}
                    href={`/nba/props/player?game=${g.id}&athlete=${t.athlete_id}`}
                  >
                    {t.player}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="pf-note">No lines collected yet.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** His saved players, each linked to tonight's game when his team plays. */
function SavedPlayers({ slate }: { slate: Slate }) {
  const rows = useFollowed();
  if (!rows?.length) return null;
  return (
    <section className="pp-card">
      <h2>Your saved players</h2>
      <div className="pp-pick">
        {rows.map((r) => {
          const team = slate.lines.find(
            (l) => l.athlete_id === r.athlete_id,
          )?.team;
          const g = slate.games.find(
            (x) => x.away_team === team || x.home_team === team,
          );
          return g ? (
            <Link
              key={r.athlete_id}
              href={`/nba/props/player?game=${g.id}&athlete=${r.athlete_id}`}
            >
              {r.player}
            </Link>
          ) : (
            <span key={r.athlete_id} className="pp-idle">
              {r.player} · no game tonight
            </span>
          );
        })}
      </div>
    </section>
  );
}

/** When the book's price was observed, and whether it is still within the Game Room's 15 fresh minutes. */
function PriceAge({
  observedAt,
  now,
}: {
  observedAt?: string | null;
  now: number;
}) {
  const age = quoteAge(observedAt, now);
  return (
    <small className="pp-age">
      {age
        ? `Seen ${time(new Date(age.at).toISOString())} ET · ${age.fresh ? "within 15 min" : "older snapshot"}`
        : "Observation time unknown"}
    </small>
  );
}
