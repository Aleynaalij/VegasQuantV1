"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import type { SportPage } from "@/lib/sport-contract";
import { byDay, soccerDesk, type SoccerMatch } from "@/lib/soccer-desk";
import "./soccer-desk.css";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const pct = (p: number) => `${Math.round(p * 100)}%`;

/** Premier League desk on the shared sports_home contract (sport "soccer"). */
export default function SoccerDesk() {
  const [page, setPage] = useState<SportPage | null>(null),
    [error, setError] = useState(false),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0);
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
      if (ok) setPage(r.data as SportPage);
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
  return (
    <section className="soccer-desk" aria-labelledby="soccer-desk-title">
      <header>
        <p className="soccer-desk-kicker">Soccer</p>
        <h1 id="soccer-desk-title">Premier League</h1>
        <p>
          This week’s fixtures with FanDuel’s match result and goals line. These
          are sportsbook prices, not Vegas Quant picks. Percentages are the
          chances the prices imply once FanDuel’s margin is removed. Both
          markets settle on 90 minutes plus stoppage time.
        </p>
      </header>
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
                  <Match key={m.game.id} m={m} access={page.access} />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </section>
  );
}

function Match({ m, access }: { m: SoccerMatch; access: boolean }) {
  const { game, state, result, total } = m;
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
