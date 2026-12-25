"use client";
// NHL anytime goal scorers, members only: FanDuel's price and his recorded season side by side.
import Link from "next/link";
import MembersOnly from "../members-only";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { noAccess, type Access } from "@/lib/membership";
import {
  byGame,
  receiveScorerBoard,
  scorerQuoteDeadline,
  type ScorerBoardState,
  SMALL,
  type ScorerRead,
  type ScorerRow,
} from "@/lib/nhl-scorers";
import NhlPlayerRail from "./nhl-player-rail";
import "@/app/nba-player-prop.css";

const EMPTY_BOARD: ScorerBoardState = { rows: null, failed: false };
const REFRESH_MS = 60_000;

const odds = (p: number) => (p > 0 ? `+${p}` : `${p}`);
const time = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export default function NhlScorers({
  embedded = false,
}: {
  /** Inside the NHL desk's tab: no back link or page title. */
  embedded?: boolean;
} = {}) {
  const [access, setAccess] = useState<Access | null>(null);
  const [board, setBoard] = useState(EMPTY_BOARD);
  const [now, setNow] = useState(Date.now);
  const { rows, failed } = board;
  const allowed = access?.allowed === true || access?.admin === true;
  useEffect(() => {
    let live = true;
    let version = 0;
    const check = () => {
      const requested = ++version;
      return supabase
        .rpc("membership_status")
        .then(
          (a) =>
            live &&
            requested === version &&
            setAccess(a.error ? noAccess : (a.data as Access)),
        );
    };
    void check();
    const stop = onUserChange(() => {
      setAccess(null);
      setBoard(EMPTY_BOARD);
      void check();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      setNow(Date.now());
      if (pending) return;
      pending = true;
      let received: ScorerRow[] | null = null;
      try {
        const result = await supabase.rpc("nhl_scorer_board", { p_hours: 36 });
        if (!result.error && Array.isArray(result.data))
          received = result.data as ScorerRow[];
      } catch {
        // The read state below also covers transport failures.
      } finally {
        pending = false;
      }
      if (!live) return;
      setNow(Date.now());
      setBoard((previous) => receiveScorerBoard(previous, received));
    };
    void refresh();
    const poll = window.setInterval(() => void refresh(), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [access, allowed]);

  useEffect(() => {
    if (!allowed || failed || !rows?.length) return;
    const deadline = rows.reduce((next, row) => {
      return Math.min(next, scorerQuoteDeadline(row, now) ?? Infinity);
    }, Infinity);
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [allowed, failed, rows, now]);

  if (access === null) return <p role="status">Checking access…</p>;
  if (!allowed)
    return (
      <div className="pp">
        {embedded ? null : (
          <Link className="pp-back" href="/nhl">
            ← NHL
          </Link>
        )}
        <MembersOnly
          title="Anytime goal scorers"
          columns={["Skater", "FanDuel price", "Goals", "Shots/game"]}
        >
          FanDuel&rsquo;s anytime price beside every skater&rsquo;s recorded
          season, for tonight&rsquo;s games.
        </MembersOnly>
      </div>
    );
  return (
    <div className="pp">
      {embedded ? (
        <Link className="pp-back" href="/nhl?tab=games">
          Browse NHL games
        </Link>
      ) : (
        <>
          <Link className="pp-back" href="/nhl">
            ← NHL
          </Link>
          <p className="pp-kicker">Research, not picks</p>
          <h1>Anytime goal scorers</h1>
        </>
      )}
      {failed ? (
        <p role="status" className="notice">
          Goal scorer prices could not refresh. Retrying automatically.
        </p>
      ) : rows == null ? (
        <p role="status">Loading prices…</p>
      ) : !rows.length ? (
        <p className="notice">
          No FanDuel anytime goal prices are recorded for upcoming games.
        </p>
      ) : null}
      <NhlPlayerRail rows={rows} now={now} failed={failed} />
      {rows?.length
        ? byGame(rows).map((game) => (
            <section key={game[0].game_id} className="pp-card">
              <h2>
                {game[0].away} @ {game[0].home} · {time(game[0].start_time)} ET
              </h2>
              {!failed &&
                !game.some((row) => scorerQuoteDeadline(row, now) !== null) && (
                  <p className="notice">
                    No current FanDuel prices for this game. Recorded scoring
                    history is shown below.
                  </p>
                )}
              <div className="nhl-scorers">
                <span />
                <b>FanDuel</b>
                <b>Implied</b>
                <b>Scored in</b>
                <b>L10</b>
                {game.map((r) => (
                  <Row
                    key={r.player}
                    r={r}
                    current={!failed && scorerQuoteDeadline(r, now) !== null}
                  />
                ))}
              </div>
            </section>
          ))
        : null}
      <p className="pf-note">
        FanDuel quotes only &ldquo;yes&rdquo;, so its implied chance includes
        the book&rsquo;s margin and runs high. &ldquo;Scored in&rdquo; counts
        his recorded games for tonight&rsquo;s team this season (from when our
        results start, late October), overtime included, shootouts excluded.
        Under {SMALL} games is a small sample. Past rates are not win chances.
      </p>
    </div>
  );
}

function Row({ r, current }: { r: ScorerRead; current: boolean }) {
  return (
    <>
      <span>
        {r.player}
        {r.team_abbr ? <small> · {r.team_abbr}</small> : null}
        {r.toi != null ? <small> · {r.toi} min</small> : null}
      </span>
      <b>{current ? odds(r.odds) : "—"}</b>
      <b>{current ? `${r.implied}%` : "—"}</b>
      <b
        className={
          !current || r.gap == null ? "" : r.gap >= 0 ? "pp-up" : "pp-down"
        }
      >
        {r.rate == null
          ? "—"
          : `${r.rate}% (${r.scored}/${r.gp})${r.small ? "*" : ""}`}
      </b>
      <b>{r.l10_gp ? `${r.l10_scored}/${r.l10_gp}` : "—"}</b>
    </>
  );
}
