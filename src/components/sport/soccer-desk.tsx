"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { createHomeReadGate } from "@/lib/home3-read-gate";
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
  TOTAL_BOOKS,
  TOTAL_AGE,
  type TotalSnapshot,
  type PropRow,
  type SoccerMatch,
} from "@/lib/soccer-desk";
import "./soccer-desk.css";
import { CalendarDays, Sparkles } from "lucide-react";
import { DeskHero, DeskTabs } from "./desk-frame";
import DeskResearch from "./desk-research";
import { deskStats } from "@/lib/desk-stats";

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
const matchLabels = {
  final: "Full time",
  pending: "Awaiting match update",
  delayed: "Delayed",
  live: "In play",
  off: "Match interrupted or cancelled",
};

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
    [totals, setTotals] = useState<TotalSnapshot[]>([]),
    [quotes, setQuotes] = useState<QuoteRow[]>([]),
    [propState, setPropState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    const gate = createHomeReadGate();
    function clear() {
      setPage(null);
      setTotals([]);
      setQuotes([]);
      setPropState("loading");
      setError(false);
    }
    async function load(current: () => boolean) {
      if (!current()) return;
      setNow(Date.now());
      try {
        const r = await supabase.rpc("sports_home", {
          p_sport: "soccer",
          p_days: 10,
        });
        if (!current()) return;
        const data = r.data as SportPage;
        if (r.error || data?.version !== 1 || data.sport !== "soccer" ||
            typeof data.access !== "boolean" || !Array.isArray(data.games) ||
            !Array.isArray(data.markets)) throw new Error("Invalid soccer schedule");
        setError(false);
        setNow(Date.now());
        setPage(data);
        setTotals([]);
        const ids = data.access
          ? data.games
              .filter((g) => !g.start_time_tbd && matchState(g, Date.now()) === "upcoming")
              .map((g) => g.id)
          : [];
        if (!ids.length) {
          setQuotes([]);
          setPropState("ready");
          return;
        }
        // Independent of the player list. Never read across a truncated capture
        // timestamp (another row at that instant could be a withdrawal).
        async function loadTotals() {
          const limit = 500;
          try {
            const q = await supabase
              .from("sports_book_quotes")
              .select("game_id,book,market,observed_at,payload")
              .eq("market", "totals")
              .in("game_id", ids.slice(0, 40))
              .in("book", [...TOTAL_BOOKS])
              .gte("observed_at", new Date(Date.now() - TOTAL_AGE).toISOString())
              .order("observed_at", { ascending: false })
              .limit(limit);
            if (!current() || q.error || !Array.isArray(q.data)) return;
            const rows = q.data as TotalSnapshot[];
            const cutoff = rows.length === limit ? Date.parse(rows[limit - 1].observed_at) : -Infinity;
            setNow(Date.now());
            setTotals(rows.filter((r) => Date.parse(r.observed_at) > cutoff));
          } catch {
            if (current()) setTotals([]);
          }
        }
        void loadTotals();
        try {
          const q = await supabase
            .from("sports_book_quotes")
            .select("game_id,observed_at,payload")
            .in("game_id", ids)
            .in("market", PROP_MARKETS as unknown as string[])
            .gte("observed_at", new Date(Date.now() - PROPS_MAX_AGE).toISOString())
            .order("observed_at", { ascending: false })
            .limit(1000);
          if (!current()) return;
          if (q.error || !Array.isArray(q.data)) throw new Error("Unavailable quotes");
          setNow(Date.now());
          setQuotes(q.data as QuoteRow[]);
          setPropState("ready");
        } catch {
          if (!current()) return;
          setQuotes([]);
          setPropState("error");
        }
      } catch {
        if (!current()) return;
        clear();
        setError(true);
      }
    }
    const refresh = () => void load(gate.begin());
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const stop = onUserChange(() => {
      const current = gate.begin();
      clear();
      // Release the auth notification lock before issuing another SDK request.
      setTimeout(() => void load(current), 0);
    });
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gate.stop();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, [retry]);
  const matches = useMemo(
    () => page ? soccerDesk(page, now, totals) : [],
    [page, now, totals],
  );
  // Close pregame offers at kickoff even when a refresh is slow.
  useEffect(() => {
    if (!page) return;
    const deadlines = [
      ...matches.map((m) => Date.parse(m.total?.expiresAt ?? "")),
      ...page.games.map((g) => Date.parse(g.start_time)),
      ...page.markets.map((m) => Date.parse(m.expires_at)),
      ...quotes.map((q) => Date.parse(q.observed_at || "") + PROPS_MAX_AGE + 1),
    ];
    const next = Math.min(...deadlines.filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [page, matches, quotes, now]);
  const days = useMemo(
    () => byDay(matches),
    [matches],
  );
  const stats = useMemo(
    () =>
      deskStats(
        (page?.games || []).map((g) => {
          const state = matchState(g, now);
          return { start: g.start_time, status: state === "off" ? g.status : state };
        }),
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
                    propState={propState}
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
          This week’s fixtures with FanDuel’s match result and goals lines from available books, plus
          the best recorded player prices from available books.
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
  propState,
  now,
}: {
  m: SoccerMatch;
  access: boolean;
  quotes: QuoteRow[];
  propState: "loading" | "ready" | "error";
  now: number;
}) {
  const { game, state, result, total } = m;
  const props = useMemo(
    () => matchProps(quotes, game.id, now),
    [quotes, game.id, now],
  );
  const score = (state === "live" || state === "final") && game.home_score !== null && game.away_score !== null;
  return (
    <li className="soccer-match" data-state={state}>
      <div className="soccer-teams">
        <span>{game.home.name}</span>
        <b aria-label={score ? "Score" : "Kickoff"}>
          {score
            ? `${game.home_score}–${game.away_score}`
            : "v"}
        </b>
        <span>{game.away.name}</span>
      </div>
      <p className="soccer-when">
        {state === "upcoming"
          ? game.start_time_tbd
            ? "Kickoff time to be confirmed"
            : `${eastern.format(new Date(game.start_time))} ET`
          : state === "off" && /POSTPON/i.test(game.status)
            ? "Postponed"
            : matchLabels[state]}
        {game.venue ? ` · ${game.venue}` : ""}
      </p>
      {state === "upcoming" && !game.start_time_tbd && access ? (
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
              <dd>No recent quote</dd>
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
                <Quoted book={total.book} at={total.observedAt} current={total.current} />
              </dd>
            ) : (
              <dd>No recent quote</dd>
            )}
          </div>
        </dl>
      ) : null}
      {state === "upcoming" && !game.start_time_tbd ? (
        access && propState !== "ready" ? (
          <p role="status" className="soccer-props-none">
            {propState === "error" ? "Player prices could not load." : "Loading player prices…"}
          </p>
        ) : access && (props.scorers.length || props.shots.length) ? (
          <Props props={props} />
        ) : (
          <PropsPreview start={game.start_time} now={now} member={access} />
        )
      ) : null}
    </li>
  );
}

function Quoted({ at, current, book }: { at: string; current: boolean; book?: string }) {
  return (
    <small className="soccer-quoted">
      {book && book + " · "}{current ? "Quoted" : "Older snapshot · refresh needed"}{" "}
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
        <span className="soccer-props-badge">{member ? "No quotes" : "Members"}</span>
      </p>
      <ul className="soccer-props-markets" aria-label="Player prop markets">
        <li>Anytime goalscorer</li>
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
function Props({ props }: { props: ReturnType<typeof matchProps> }) {
  const { scorers, shots } = props;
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
              <br />
              <time dateTime={r.best.observedAt}>
                {quotedAt.format(new Date(r.best.observedAt))} ET
              </time>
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
