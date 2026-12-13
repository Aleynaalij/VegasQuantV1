"use client";
import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Target,
  CheckCircle2,
  Search,
} from "lucide-react";
import { DeskTabs, type DeskTab } from "./sport/desk-frame";
import { LaySlipDock, type LaySlipApi } from "./lay-slip";
import { combinedPrice, fmtOdds, legPrice } from "@/lib/lay-slip";
import { nbaWhen, nbaIsLive, nbaAwaiting } from "@/lib/nba-home";
import { deskGames, deskMarkets, deskSlipState } from "@/lib/nba-desk-view";
import type { NbaGame } from "@/lib/nba-board";
import { sameGame, type LiveGame } from "@/lib/live-scores";
import { quoteTime, type NbaQuoteRow } from "@/lib/nba-slate";
import { americanPrice, type MoneylineRead } from "@/lib/home-props";
import type { PropRow, PropSort } from "@/lib/nba-props";
import type { Market } from "@/lib/nba-research-tab";
import type { Slate } from "@/lib/nba-tonight";
import NbaTeamLogo from "./nba-team-logo";
import { NbaAvailabilitySummary } from "./nba-lineups";
import shared from "./nfl-slate.module.css";
import s from "./nba-dashboard.module.css";

type Home = {
  tabs: DeskTab[];
  games: NbaGame[];
  scores: LiveGame[] | null;
  clock: number;
  loaded: boolean;
  scheduleError: boolean;
  notice: string;
  allowed: boolean;
  faces: Record<string, MoneylineRead>;
  quotes: Record<string, Record<string, NbaQuoteRow>>;
};
export const DashboardContext = createContext<Home | null>(null);
type Props = {
  home: Home;
  slate: Slate | null;
  member: boolean;
  error: string;
  full: ReactNode;
  teaser: ReactNode;
  query: string;
  setQuery: (v: string) => void;
  game: string;
  setGame: (v: string) => void;
  market: Market | "all";
  setMarket: (m: Market | "all") => void;
  sort: PropSort;
  setSort: (s: PropSort) => void;
  shown: PropRow[];
  row: (r: PropRow) => ReactNode;
  slip: LaySlipApi;
};
const time = (v: string) =>
  nbaWhen(v, { hour: "numeric", minute: "2-digit" }) + " ET";
const short = (g: NbaGame, side: "away" | "home") =>
  side === "away"
    ? g.away_abbreviation || g.away_team
    : g.home_abbreviation || g.home_team;
const label = (g: NbaGame) => short(g, "away") + " @ " + short(g, "home");
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
function matchup(g: NbaGame, h: Home) {
  const score = h.scores?.find(
    (x) =>
      sameGame(x, { away: g.away_team, home: g.home_team, start: g.tipoff }) &&
      x.state !== "pre",
  );
  const live = score ? score.state === "in" : nbaIsLive(g, h.clock);
  const final = score ? score.state === "post" : g.status === "STATUS_FINAL";
  const away = score ? score.away.score : g.away_score,
    home = score ? score.home.score : g.home_score;
  const scoreText =
    (live || final) && away != null && home != null
      ? away + " – " + home
      : null;
  const status =
    score?.detail ||
    (final
      ? "Final"
      : live
        ? "Live"
        : nbaAwaiting(g, h.clock)
          ? "Awaiting update"
          : g.tipoff_tbd
            ? "Tip TBD"
            : g.status === "STATUS_SCHEDULED"
              ? time(g.tipoff)
              : g.status?.replace(/^STATUS_/, "").replaceAll("_", " ") ||
                time(g.tipoff));
  const quotes = h.allowed && !score ? h.quotes[g.id] : undefined;
  const lines = deskMarkets(g, quotes, h.clock);
  const face = lines && quotes ? h.faces[g.id] : undefined;
  return { g, live, status, scoreText, lines, face, quotes };
}
type Match = ReturnType<typeof matchup>;
function Logo({ g, away, size }: { g: NbaGame; away: boolean; size: number }) {
  return (
    <NbaTeamLogo
      team={away ? g.away_team : g.home_team}
      abbreviation={away ? g.away_abbreviation : g.home_abbreviation}
      size={size}
    />
  );
}
function Ribbon({
  games,
  active,
  choose,
}: {
  games: Match[];
  active?: Match;
  choose: (id: string) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rail.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (el && rail.current)
      rail.current.scrollLeft =
        el.offsetLeft - (rail.current.clientWidth - el.offsetWidth) / 2;
  }, [active?.g.id]);
  return (
    <section
      className={shared.strip + " " + s.strip}
      aria-label="NBA matchups"
      data-no-tab-swipe
    >
      <button
        aria-label="Previous games"
        onClick={() => rail.current?.scrollBy({ left: -350 })}
      >
        <ChevronLeft />
      </button>
      <div ref={rail}>
        {games.map(({ g, live, status, scoreText, lines }) => (
          <button
            key={g.id}
            aria-pressed={active?.g.id === g.id}
            onClick={() => choose(g.id)}
          >
            <small>
              {live ? (
                <em>● Live</em>
              ) : (
                nbaWhen(g.tipoff, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })
              )}
              <b>{active?.g.id === g.id ? "Selected" : ""}</b>
            </small>
            <strong>
              <Logo g={g} away size={24} />
              {short(g, "away")} <span>@</span> {short(g, "home")}
              <Logo g={g} away={false} size={24} />
            </strong>
            <span>
              {scoreText ? scoreText + " · " : ""}
              {status}
              {lines?.spread[0]
                ? " · " +
                  short(g, "away") +
                  " " +
                  signed(lines.spread[0].point!)
                : ""}
              {lines?.total[0] ? <i>O/U {lines.total[0].point}</i> : null}
            </span>
          </button>
        ))}
      </div>
      <button
        aria-label="Next games"
        onClick={() => rail.current?.scrollBy({ left: 350 })}
      >
        <ChevronRight />
      </button>
    </section>
  );
}
function MatchCard({ match: m, slate }: { match: Match; slate: Slate | null }) {
  const { g, face } = m;
  const pct = face ? Math.round(face.away.probability * 100) : null;
  const injuries = [g.away_team, g.home_team].flatMap(
    (t) => slate?.injuries.get(t) || [],
  );
  return (
    <section className={s.card + " " + s.match}>
      <h2>Game matchup · {label(g)}</h2>
      <div className={s.duel}>
        <div>
          <Logo g={g} away size={58} />
          <b>{g.away_team}</b>
        </div>
        <strong>{m.scoreText || "VS"}</strong>
        <div>
          <Logo g={g} away={false} size={58} />
          <b>{g.home_team}</b>
        </div>
      </div>
      <div className={s.body}>
        <p className={s.center}>
          {m.status}
          {g.venue ? " · " + g.venue : ""}
        </p>
        {pct !== null && (
          <div className={s.prob}>
            FanDuel · no-vig win probability
            <div
              style={{
                background:
                  "linear-gradient(90deg,#39cd95 " +
                  pct +
                  "%,#ee6472 " +
                  pct +
                  "%)",
              }}
            />
            <span>
              <b>
                {short(g, "away")} {pct}%
              </b>
              <b>
                {100 - pct}% {short(g, "home")}
              </b>
            </span>
          </div>
        )}
        {[g.away_team, g.home_team].map((team, i) => {
          const p = slate?.pace?.find((x) => x.team === team);
          return p ? (
            <div key={team} className={s.stat}>
              <span>
                {short(g, i ? "home" : "away")} pace{" "}
                <small>· {p.games} games</small>
              </span>
              <b>{p.pace.toFixed(1)} / 48</b>
            </div>
          ) : null;
        })}
        <NbaAvailabilitySummary
          game={{
            away: g.away_abbreviation,
            home: g.home_abbreviation,
            start: g.tipoff,
            tbd: g.tipoff_tbd,
          }}
        />
        {injuries.length > 0 && (
          <details key={g.id}>
            <summary>Injury notes ({injuries.length})</summary>
            {injuries.map((r, i) => (
              <p key={i}>
                {r.player} · {r.status} {r.injury}
              </p>
            ))}
          </details>
        )}
        {g.slug && (
          <Link href={"/nba/games/" + encodeURIComponent(g.slug)}>
            Full matchup &amp; selections →
          </Link>
        )}
      </div>
    </section>
  );
}
function Markets({ match: m }: { match: Match }) {
  const { g, face, lines, quotes } = m;
  const stamp = (k: string) => {
    const t = quotes?.[k] && quoteTime(quotes[k]);
    return t ? <small>{time(new Date(t).toISOString())}</small> : null;
  };
  return (
    <section className={s.card + " " + s.markets}>
      <h2>Market lines · {label(g)}</h2>
      <div className={s.body}>
        {face || lines?.spread.length || lines?.total.length ? (
          <>
            <small>FanDuel · pregame snapshots</small>
            {face && (
              <div className={s.line}>
                <span>Moneyline {stamp("h2h")}</span>
                <b>
                  {short(g, "away")} {americanPrice(face.away.price)}
                </b>
                <b>
                  {short(g, "home")} {americanPrice(face.home.price)}
                </b>
              </div>
            )}
            {lines &&
              (["spread", "total"] as const).map(
                (k) =>
                  lines[k].length > 0 && (
                    <div className={s.line} key={k}>
                      <span>
                        {k === "spread" ? "Spread" : "Total"}
                        {stamp(k + "s")}
                      </span>
                      {lines[k].map((o, i) => (
                        <b key={o.name}>
                          {k === "spread"
                            ? short(g, i ? "home" : "away") +
                              " " +
                              signed(o.point!)
                            : o.name + " " + o.point}{" "}
                          <small>({americanPrice(o.price)})</small>
                        </b>
                      ))}
                    </div>
                  ),
              )}
          </>
        ) : (
          <p>Current pregame lines unavailable.</p>
        )}
      </div>
    </section>
  );
}
function Builder({
  active,
  now,
  dock,
}: {
  active: LaySlipApi["legs"];
  now: number;
  dock: ReactNode;
}) {
  const refPrice = combinedPrice(active, now);
  return (
    <section
      className={s.card + " " + s.builder}
      aria-label="Active slip builder"
    >
      <h2>
        Active slip builder · {active.length}{" "}
        {active.length === 1 ? "leg" : "legs"}
      </h2>
      <div className={s.body}>
        <ul>
          {active.map((l) => (
            <li key={l.key}>
              <span>
                <b>{l.player}</b> {l.side} {l.line} {l.stat} (
                {fmtOdds(legPrice(l))})<small>{l.game}</small>
              </span>
              <CheckCircle2 size={20} />
            </li>
          ))}
        </ul>
        {refPrice !== null && (
          <div className={s.stat}>
            Combined reference price <b>{fmtOdds(refPrice)}</b>
          </div>
        )}
      </div>
      {dock}
    </section>
  );
}
function Preview({ p, expand }: { p: Props; expand: () => void }) {
  const [limit, setLimit] = useState(4);
  useEffect(() => {
    const mq = matchMedia("(max-width:1050px)");
    const sync = () => setLimit(mq.matches ? 3 : 4);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const { member, slate, shown, market, game, sort } = p;
  const selection = slate?.games.find((x) => x.id === game);
  return (
    <section
      className={s.finder + " " + s.card + " pf"}
      aria-label="Prop Finder"
    >
      <header>
        <Target size={23} />
        <div>
          <h2>Prop Finder · Projection vs line</h2>
          <small>
            {member && slate
              ? shown.length +
                " props · FanDuel" +
                (slate.propsAt ? " · " + time(slate.propsAt) : "")
              : "NBA · Player research"}
          </small>
        </div>
      </header>
      {member && (
        <>
          <div className={s.filters} data-no-tab-swipe>
            {(["all", "player_points", "player_rebounds"] as const).map(
              (k, i) => (
                <button
                  key={k}
                  aria-pressed={market === k}
                  onClick={() => p.setMarket(k)}
                >
                  {["All props", "Points", "Rebounds"][i]}
                </button>
              ),
            )}
            <button
              aria-pressed={sort === "gap"}
              onClick={() => p.setSort("gap")}
            >
              Biggest gap
            </button>
            <button
              aria-pressed={sort === "hot"}
              onClick={() => p.setSort("hot")}
            >
              Hottest L10
            </button>
          </div>
          <div className={s.scope}>
            <button disabled={game === "all"} onClick={() => p.setGame("all")}>
              {game === "all"
                ? "All games"
                : (selection
                    ? (selection.away_abbreviation || selection.away_team) +
                      " @ " +
                      (selection.home_abbreviation || selection.home_team)
                    : "Selected game") + " ×"}
            </button>
            <span>Recent hits · last 10</span>
          </div>
        </>
      )}
      {p.error ? (
        <p role="status">{p.error}</p>
      ) : !slate ? (
        <p role="status">Loading player lines…</p>
      ) : !member ? (
        p.teaser
      ) : shown.length ? (
        <ul className="pf-list">{shown.slice(0, limit).map(p.row)}</ul>
      ) : (
        <p role="status">
          {!slate.games.length
            ? "No upcoming games in the current prop window."
            : "No matching props. Try another game or filter."}
        </p>
      )}
      <button className={s.more} onClick={expand}>
        {member && shown.length > limit
          ? "View " + (shown.length - limit) + " more player props"
          : "Open full Prop Finder"}{" "}
        <ChevronDown size={17} />
      </button>
    </section>
  );
}
export function NbaDashboard(p: Props) {
  const { home: h, slate, game, slip } = p;
  const [dismissed, setDismissed] = useState<LaySlipApi["legs"]>([]);
  const { active, visible } = deskSlipState(slip.legs, dismissed, h.clock);
  const dock = (
    <div className={s.dock}>
      <LaySlipDock desk slip={slip} />
      <button
        type="button"
        className={s.dismiss}
        aria-label="Hide slip without removing legs"
        onClick={() => setDismissed(active)}
      >
        ×
      </button>
    </div>
  );
  const propsTab = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const host = mounted ? document.getElementById("nba-desk-search") : null;
  const dateHost = mounted ? document.getElementById("nba-desk-date") : null;
  const games = deskGames(h.games, slate?.games[0]?.tipoff).map((g) =>
    matchup(g, h),
  );
  const m =
    games.find((x) => x.g.id === game) ??
    games.find((x) => x.live) ??
    games.find((x) => Date.parse(x.g.tipoff) > h.clock) ??
    games[0];
  const day = games[0]?.g.tipoff;
  const context = day
    ? nbaWhen(day, { month: "short", day: "numeric", weekday: "short" }) +
      " · " +
      games.length +
      " NBA " +
      (games.length === 1 ? "game" : "games")
    : h.scheduleError
      ? "Schedule unavailable"
      : h.loaded
        ? "No games scheduled"
        : "Loading slate…";
  const search = (
    <label className={s.input}>
      <Search size={16} />
      <input
        type="search"
        placeholder="Search players, teams, props…"
        aria-label="Search NBA props"
        value={p.query}
        onChange={(e) => p.setQuery(e.target.value)}
      />
    </label>
  );
  const overview = (
    <>
      {games.length > 0 && (
        <Ribbon games={games} active={m} choose={p.setGame} />
      )}
      <div className={s.grid}>
        <Preview
          p={p}
          expand={() => {
            propsTab.current?.click();
            propsTab.current?.focus({ preventScroll: true });
            propsTab.current
              ?.closest(".desk-tabs-bar")
              ?.scrollIntoView({ block: "start" });
          }}
        />
        {m && <MatchCard match={m} slate={p.member ? slate : null} />}
        {visible && <Builder active={active} now={h.clock} dock={dock} />}
        {m && <Markets match={m} />}
      </div>
      {h.notice && <p role="status">{h.notice}</p>}
    </>
  );
  const tabs = h.tabs.map((t) =>
    t.id === "props"
      ? {
          ...t,
          buttonRef: propsTab,
          panel: (
            <>
              {p.full}
              {visible && dock}
            </>
          ),
        }
      : t.id === "games"
        ? {
            ...t,
            panel: (
              <>
                {overview}
                <div className={s.schedule}>{t.panel}</div>
              </>
            ),
          }
        : t,
  );
  return (
    <>
      {host && p.member && createPortal(search, host)}
      {!visible && active.length > 0 && (
        <button
          type="button"
          className={s.restore}
          onClick={() => setDismissed([])}
        >
          Show slip ({active.length})
        </button>
      )}
      {dateHost && createPortal(context, dateHost)}
      <div className={shared.title}>
        <h1>NBA Desk</h1>
        <span>{context}</span>
      </div>
      {p.member && p.query && (
        <button className={s.clear} onClick={() => p.setQuery("")}>
          Clear “{p.query}” ×
        </button>
      )}
      <DeskTabs sport="nba" tabs={tabs} label="NBA desk" />
    </>
  );
}
