"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import type { SportPage } from "@/lib/sport-contract";
import type { QuoteRow } from "@/lib/best-price";
import {
  byDay,
  matchProps,
  matchState,
  PROP_BOOKS,
  PROP_MARKETS,
  PROPS_MAX_AGE,
  propsEta,
  soccerDesk,
  type PropRow,
  type SoccerMatch,
} from "@/lib/soccer-desk";
import "./soccer-desk.css";
import { CalendarDays, Sparkles } from "lucide-react";
import { DeskHero, DeskTabs } from "./desk-frame";
import DeskResearch from "./desk-research";
import { deskStats } from "@/lib/desk-stats";
import { soccerCards } from "@/lib/soccer-player-cards";
import SoccerPlayerRail from "./soccer-player-rail";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const pct = (p: number) => `${Math.round(p * 100)}%`;
const quotedAt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const SHOWN = 6;

/** Premier League desk on the shared sports_home contract (sport "soccer"). */
export default function SoccerDesk({
  framed = false,
}: {
  /** The tabbed desk: a pitch hero, then Fixtures / Research. */
  framed?: boolean;
} = {}) {
  const [page, setPage] = useState<SportPage | null>(null),
    [error, setError] = useState(false),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0),
    [quotes, setQuotes] = useState<QuoteRow[]>([]);
  useEffect(() => {
    let live = true,
      generation = 0;
    async function load() {
      setNow(Date.now());
      const n = ++generation;
      const r = await supabase.rpc("sports_home", {
        p_sport: "soccer",
        p_days: 10,
      });
      if (!live || n !== generation) return;
      const ok = !r.error && r.data?.version === 1 && r.data.sport === "soccer";
      setError(!ok);
      if (!ok) return;
      const data = r.data as SportPage;
      setPage(data);
      // Player props: other books' quotes, members only (RLS). A failed read only hides props.
      const ids = data.access
        ? data.games
            .filter((g) => !g.completed && Date.parse(g.start_time) > Date.now())
            .map((g) => g.id)
        : [];
      const q = ids.length
        ? await supabase
            .from("sports_book_quotes")
            .select("game_id,observed_at,payload")
            .in("game_id", ids)
            .in("market", PROP_MARKETS as unknown as string[])
            .gte(
              "observed_at",
              new Date(Date.now() - PROPS_MAX_AGE).toISOString(),
            )
            .order("observed_at", { ascending: false })
            .limit(1000)
        : null;
      if (!live || n !== generation) return;
      setQuotes(q && !q.error ? ((q.data || []) as QuoteRow[]) : []);
    }
    void load();
    const timer = setInterval(load, 60000);
    const stop = onUserChange(() => {
      setPage(null);
      void load();
    });
    return () => {
      live = false;
      clearInterval(timer);
      stop();
    };
  }, [retry]);
  const days = useMemo(
    () => (page ? byDay(soccerDesk(page, now)) : []),
    [page, now],
  );
  // Player cards: members only, upcoming matches with a confirmed kickoff.
  const cards = useMemo(() => {
    if (!page?.access) return [];
    const games = page.games.filter(
      (g) =>
        g.sport === "soccer" &&
        !g.start_time_tbd &&
        matchState(g, now) === "upcoming",
    );
    return soccerCards(
      games,
      new Map(games.map((g) => [g.id, matchProps(quotes, g.id, now)])),
    );
  }, [page, quotes, now]);
  const stats = useMemo(
    () =>
      deskStats(
        (page?.games || []).map((g) => ({
          start: g.start_time,
          status: g.completed ? "STATUS_FINAL" : g.status,
        })),
        now,
      ),
    [page, now],
  );
  const fixtures = (
    <>
      {error ? (
        <p role="status" className="soccer-desk-note">
          The Premier League schedule could not load.{" "}
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !page ? (
        <p role="status" className="soccer-desk-note">
          Loading fixtures…
        </p>
      ) : !days.length ? (
        <p role="status" className="soccer-desk-note">
          No Premier League matches in the next ten days.
        </p>
      ) : (
        <>
          {!page.access ? (
            <p className="soccer-desk-note">
              Sign in as a member to see sportsbook prices.
            </p>
          ) : null}
          <SoccerPlayerRail cards={cards} />
          {days.map(({ day, matches }) => (
            <section key={day} className="soccer-day" aria-label={day}>
              <h2>{day}</h2>
              <ul>
                {matches.map((m) => (
                  <Match
                    key={m.game.id}
                    m={m}
                    access={page.access}
                    quotes={quotes}
                    now={now}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </>
  );
  if (framed)
    return (
      <section className="soccer-desk" aria-labelledby="soccer-desk-title">
        <DeskHero
          sport="soccer"
          headingId="soccer-desk-title"
          stats={[
            { label: "Today", value: page ? stats.today : null },
            {
              label: "Live",
              value: page ? stats.live : null,
              live: stats.live > 0,
            },
            {
              label: "Next 10 days",
              value: page ? stats.ahead + stats.live : null,
            },
          ]}
        />
        <DeskTabs
          sport="soccer"
          label="Premier League desk"
          tabs={[
            {
              id: "fixtures",
              label: "Fixtures",
              icon: CalendarDays,
              count: page ? stats.today : null,
              panel: (
                <>
                  {fixtures}
                  <p className="desk-fine">
                    Sportsbook prices, not picks · % = no-vig chance · 90 min +
                    stoppage
                  </p>
                </>
              ),
            },
            {
              id: "research",
              label: "Research",
              icon: Sparkles,
              panel: <DeskResearch sport="soccer" />,
            },
          ]}
        />
      </section>
    );
  return (
    <section className="soccer-desk" aria-labelledby="soccer-desk-title">
      <header>
        <p className="soccer-desk-kicker">Soccer</p>
        <h1 id="soccer-desk-title">Premier League</h1>
        <p>
          This week’s fixtures with FanDuel’s match result and goals line, plus
          the best player prices across BetMGM, Caesars, BetRivers and Fanatics.
          These are sportsbook prices, not Vegas Quant picks. Match percentages
          are the chances the prices imply once FanDuel’s margin is removed.
          Everything settles on 90 minutes plus stoppage time.
        </p>
      </header>
      {fixtures}
    </section>
  );
}

function Match({
  m,
  access,
  quotes,
  now,
}: {
  m: SoccerMatch;
  access: boolean;
  quotes: QuoteRow[];
  now: number;
}) {
  const { game, state, result, total } = m;
  const props = useMemo(
    () => matchProps(quotes, game.id, now),
    [quotes, game.id, now],
  );
  const score = game.home_score !== null && game.away_score !== null;
  return (
    <li className="soccer-match" data-state={state}>
      <div className="soccer-teams">
        <span>{game.home.name}</span>
        <b aria-label={score ? "Score" : "Kickoff"}>
          {score && state !== "upcoming"
            ? `${game.home_score}–${game.away_score}`
            : "v"}
        </b>
        <span>{game.away.name}</span>
      </div>
      <p className="soccer-when">
        {state === "final"
          ? "Full time"
          : state === "live"
            ? "In play"
            : state === "off"
              ? "Postponed or cancelled"
              : game.start_time_tbd
                ? "Kickoff time to be confirmed"
                : `${eastern.format(new Date(game.start_time))} ET`}
        {game.venue ? ` · ${game.venue}` : ""}
      </p>
      {state === "upcoming" && access ? (
        <dl>
          <div>
            <dt>Match result</dt>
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
                    <b>{signed(result[side].odds)}</b>
                    <small>{pct(result.fair[side])}</small>
                  </span>
                ))}
                <Quoted at={result.observedAt} current={result.current} />
              </dd>
            ) : (
              <dd>Not quoted yet</dd>
            )}
          </div>
          <div>
            <dt>Goals</dt>
            {total ? (
              <dd className="soccer-total">
                <span>
                  O {total.line} <b>{signed(total.over.odds)}</b>
                </span>
                <span>
                  U {total.line} <b>{signed(total.under.odds)}</b>
                </span>
                <Quoted at={total.observedAt} current={total.current} />
              </dd>
            ) : (
              <dd>Not quoted yet</dd>
            )}
          </div>
        </dl>
      ) : null}
      {state === "upcoming" && !game.start_time_tbd ? (
        props.scorers.length || props.shots.length ? (
          access ? <Props props={props} /> : <PropsPreview start={game.start_time} now={now} member={false} />
        ) : (
          <PropsPreview start={game.start_time} now={now} member={access} />
        )
      ) : null}
    </li>
  );
}

function Quoted({ at, current }: { at: string; current: boolean }) {
  return (
    <small className="soccer-quoted">
      {current ? "Quoted" : "Older snapshot · refresh needed"}{" "}
      <time dateTime={at}>{eastern.format(new Date(at))} ET</time>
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
        <span className="soccer-props-badge">{member ? "Coming" : "Members"}</span>
      </p>
      <ul className="soccer-props-markets" aria-label="Player prop markets">
        <li>Anytime goalscorer</li>
        <li>Shots on target</li>
      </ul>
      <p className="soccer-props-none">
        {member
          ? eta.state === "scheduled"
            ? <>Prices post around <time dateTime={new Date(eta.at).toISOString()}>{quotedAt.format(new Date(eta.at))} ET</time>, the day before kickoff, and refresh in the last three hours.</>
            : "Prices are expected on the next refresh."
          : "Members see the best price across books for every player."}{" "}
        From {PROP_BOOKS.join(", ")}.
      </p>
    </div>
  );
}

/** Best price per player across books, favourites first; one book quoting is still shown. */
function Props({ props }: { props: ReturnType<typeof matchProps> }) {
  const { scorers, shots, observedAt } = props;
  return (
    <details className="soccer-props">
      <summary>
        Player props
        <small>
          {scorers.length ? `${scorers.length} scorers` : ""}
          {scorers.length && shots.length ? " · " : ""}
          {shots.length ? `${shots.length} shots lines` : ""}
        </small>
      </summary>
      {scorers.length ? (
        <PropList title="Anytime goalscorer" rows={scorers} />
      ) : null}
      {shots.length ? (
        <PropList title="Shots on target" rows={shots} shots />
      ) : null}
      {observedAt ? (
        <small className="soccer-quoted">
          Best price across books · quoted{" "}
          <time dateTime={observedAt}>
            {quotedAt.format(new Date(observedAt))} ET
          </time>
        </small>
      ) : null}
    </details>
  );
}

function PropList({
  title,
  rows,
  shots = false,
}: {
  title: string;
  rows: PropRow[];
  shots?: boolean;
}) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, SHOWN);
  return (
    <div className="soccer-prop-list">
      <h3>{title}</h3>
      <ol>
        {list.map((r) => (
          <li key={`${r.player}|${r.line}`}>
            <span>
              {r.player}
              {shots && r.line !== null ? (
                <small> {Math.ceil(r.line)}+ on target</small>
              ) : null}
            </span>
            <b>{signed(r.best.price)}</b>
            <small>
              {r.best.book}
              {r.quotes.length > 1 ? ` · best of ${r.quotes.length}` : ""}
            </small>
          </li>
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
