"use client";
// NHL anytime goal scorers, members only: FanDuel's price and his recorded season side by side.
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { noAccess, type Access } from "@/lib/membership";
import {
  byGame,
  scorerReads,
  SMALL,
  type ScorerRead,
  type ScorerRow,
} from "@/lib/nhl-scorers";
import "@/app/nba-player-prop.css";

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
  const [rows, setRows] = useState<ScorerRead[] | null>(null);
  const [error, setError] = useState("");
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
    const stop = onUserChange(() => {
      setAccess(null);
      setRows(null);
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
    supabase.rpc("nhl_scorer_board", { p_hours: 36 }).then((r) => {
      if (!live) return;
      if (r.error) setError("Goal scorer prices could not load. Retry soon.");
      else setRows(scorerReads((r.data || []) as ScorerRow[]));
    });
    return () => {
      live = false;
    };
  }, [allowed]);

  if (access === null) return <p role="status">Checking access…</p>;
  if (!allowed)
    return (
      <div className="pp">
        <Link className="pp-back" href="/nhl">
          ← NHL
        </Link>
        <p className="notice">
          Goal scorer research is for members: FanDuel&rsquo;s anytime price
          beside every skater&rsquo;s recorded season.
        </p>
        <Link className="vq-btn" href="/membership">
          See membership
        </Link>
      </div>
    );
  return (
    <div className="pp">
      {embedded ? null : (
        <>
          <Link className="pp-back" href="/nhl">
            ← NHL
          </Link>
          <p className="pp-kicker">Research, not picks</p>
          <h1>Anytime goal scorers</h1>
        </>
      )}
      {error ? (
        <p className="notice">{error}</p>
      ) : rows == null ? (
        <p role="status">Loading prices…</p>
      ) : !rows.length ? (
        <p className="notice">
          No anytime goal prices stored for games in the next 36 hours yet. We
          check FanDuel from the morning of game day and again in the hours
          before puck drop.
        </p>
      ) : (
        byGame(rows).map((game) => (
          <section key={game[0].game_id} className="pp-card">
            <h2>
              {game[0].away} @ {game[0].home} · {time(game[0].start_time)} ET
            </h2>
            <div className="nhl-scorers">
              <span />
              <b>FanDuel</b>
              <b>Implied</b>
              <b>Scored in</b>
              <b>L10</b>
              {game.map((r) => (
                <Row key={r.player} r={r} />
              ))}
            </div>
          </section>
        ))
      )}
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

function Row({ r }: { r: ScorerRead }) {
  return (
    <>
      <span>
        {r.player}
        {r.team_abbr ? <small> · {r.team_abbr}</small> : null}
        {r.toi != null ? <small> · {r.toi} min</small> : null}
      </span>
      <b>{odds(r.odds)}</b>
      <b>{r.implied}%</b>
      <b className={r.gap == null ? "" : r.gap >= 0 ? "pp-up" : "pp-down"}>
        {r.rate == null
          ? "—"
          : `${r.rate}% (${r.scored}/${r.gp})${r.small ? "*" : ""}`}
      </b>
      <b>{r.l10_gp ? `${r.l10_scored}/${r.l10_gp}` : "—"}</b>
    </>
  );
}
