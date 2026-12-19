"use client";
import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import type { Report } from "@/lib/epl-research";
import type { SportGame } from "@/lib/sport-contract";
import "./epl-report.css";

export function useReports(games: SportGame[] | undefined) {
  const [reports, set] = useState<Report[]>([]);
  useEffect(() => {
    if (!games) {
      set([]);
      return;
    }
    const control = new AbortController();
    // A slow research read must never hold the desk open or retain an old report.
    const timeout = window.setTimeout(() => {
      control.abort();
      set([]);
    }, 8000);
    async function read() {
      try {
        const token = (await supabase.auth.getSession()).data.session
          ?.access_token;
        if (!token) throw Error();
        const res = await fetch("/api/soccer/research", {
          signal: control.signal,
          cache: "no-store",
          redirect: "error",
          headers: { Authorization: "Bearer " + token },
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!control.signal.aborted) set(Array.isArray(data) ? data : []);
      } catch {
        if (!control.signal.aborted) set([]);
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void read();
    return () => {
      window.clearTimeout(timeout);
      control.abort();
    };
  }, [games]);
  return reports;
}
const pct = (n: number) => (100 * n).toFixed(1) + "%";
export function RecordRows({ r, venue }: { r: Pick<Report,"home"|"away">; venue: boolean }) {
  const values = (s: Report["home"]) => {
    const a = venue ? s.venue : s.overall;
    return a
      ? [
          a.n,
          [a.wins, a.draws, a.losses].join("–"),
          pct(a.wins / a.n),
          a.scored.toFixed(2),
          a.allowed.toFixed(2),
          pct(a.btts),
          pct(a.over15),
          pct(a.over25),
        ]
      : [];
  };
  const x = values(r.home),
    y = values(r.away);
  return (
    <details>
      <summary>{venue ? "Home vs away" : "All venues"} · this season</summary>
      {[
        "Played",
        "W–D–L",
        "Win rate",
        "Goals per game",
        "Conceded per game",
        "Both scored",
        "Over 1.5",
        "Over 2.5",
      ].map((label, i) => (
        <div className="epl-row" key={label}>
          <b>{x[i] ?? "—"}</b>
          {label}
          <b>{y[i] ?? "—"}</b>
        </div>
      ))}
    </details>
  );
}
function Scores({ games }: { games: Report["meetings"] }) {
  return games.length ? (
    games.map((m) => (
      <p key={m.date + m.home}>
        <small>{m.date}</small> {m.home} {m.hg}–{m.ag} {m.away}
      </p>
    ))
  ) : (
    <p>No meetings on file in this window.</p>
  );
}
export function EplReport({ r }: { r: Report }) {
  const f = r.model;
  return (
    <section className="epl-report" aria-label="VQ match research">
      <strong>VQ forecast · experimental</strong>
      <div className="epl-row">
        <b>{r.home.name}</b>Draw<b>{r.away.name}</b>
      </div>
      {f ? (
        <>
          <div className="epl-row epl-chance">
            {f.p.map((p, i) => (
              <b key={i}>{pct(p)}</b>
            ))}
          </div>
          <p>
            Projected goals{" "}
            <b>
              {f.h.toFixed(2)} – {f.a.toFixed(2)}
            </b>
          </p>
          {typeof f.btts === "number" ? (
            <p>Both teams score <b>{pct(f.btts)}</b></p>
          ) : null}
          {typeof f.over15 === "number" || typeof f.over === "number" ? (
            <p className="epl-totals">
              {typeof f.over15 === "number" && Number.isFinite(f.over15) && (
                <span>Over 1.5 <b>{pct(f.over15)}</b></span>
              )}
              {typeof f.over === "number" ? (
                <span>Over 2.5 <b>{pct(f.over)}</b></span>
              ) : null}
            </p>
          ) : null}
          {f.btts === null || f.over === null || f.over15 === null ? (
            <p>Goals markets are under review.</p>
          ) : null}
        </>
      ) : (
        <p>Insufficient history for a forecast.</p>
      )}
      <details>
        <summary>Form &amp; head-to-head</summary>
        {[r.home, r.away].map((t) => (
          <div className="epl-form" key={t.name}>
            {t.name}{" "}
            <b>
              {t.recent
                .map((m) => {
                  const d = (m.hg - m.ag) * (m.home === t.name ? 1 : -1);
                  return d === 0 ? "D" : d > 0 ? "W" : "L";
                })
                .reverse()
                .join(" ")}
            </b>
          </div>
        ))}
        <small>Up to five league games · latest on right</small>
        <RecordRows r={r} venue />
        <RecordRows r={r} venue={false} />
        <details>
          <summary>Recent results</summary>
          {[r.home, r.away].map((t) => (
            <section key={t.name}>
              <strong>{t.name}</strong>
              <Scores games={t.recent} />
            </section>
          ))}
        </details>
        <details>
          <summary>Previous EPL meetings · up to six</summary>
          <Scores games={r.meetings} />
        </details>
        {f ? (
          <p>
            Based on {f.n} EPL games, using goals, shots, recency and home
            advantage. Excludes odds and lineups. Research only. No betting edge
            established.
          </p>
        ) : null}
      </details>
      <small>ESPN results through {r.through} · 90 min</small>
    </section>
  );
}
