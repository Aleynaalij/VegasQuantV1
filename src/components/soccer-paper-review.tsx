"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { american, marketOver, paperRecord, type PaperTrade, type RecordRow } from "@/lib/soccer-paper";
import { Shell } from "./ui";
import "./soccer-paper-review.css";

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const when = (s: string) =>
  new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function SoccerPaperReview() {
  const admin = useIsAdmin(),
    [data, setData] = useState<{ history: number; trades: PaperTrade[]; record: RecordRow[] } | null>(null),
    [error, setError] = useState(false),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(false);
    if (admin)
      void Promise.resolve(supabase.rpc("soccer_paper_review"))
        .then((r) => {
          if (!live) return;
          if (r.error || !r.data || !Array.isArray(r.data.trades) || !Array.isArray(r.data.record)) setError(true);
          else setData({ history: Number(r.data.history) || 0, trades: r.data.trades, record: r.data.record });
        })
        .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [admin, refresh]);
  // The record covers every call; the table shows the newest 200.
  const rec = data ? paperRecord(data.record) : null;
  return (
    <Shell active="admin">
      <section className="soccer-paper">
        <span className="eyebrow">PRIVATE · NOT SHOWN TO MEMBERS</span>
        <h1>Premier League over/under paper trades</h1>
        {admin === null ? (
          <p role="status">Checking admin access…</p>
        ) : !admin ? (
          <p>An MFA-verified admin account is required to view this log.</p>
        ) : (
          <>
            <p>
              The goals model’s over/under 2.5 call for each match, logged before kickoff against the prices on file
              (FanDuel when it quotes the line, otherwise the book with the smallest margin) and graded after full time. A
              pick needs a 5% expected return. The backtest showed no proven edge; this log is the live test.
            </p>
            <button type="button" className="vq-btn ghost" onClick={() => setRefresh((n) => n + 1)}>
              Refresh
            </button>
            {error ? (
              <p role="alert">The log could not load. Please retry.</p>
            ) : !data || !rec ? (
              <p role="status">Loading…</p>
            ) : (
              <>
                <dl className="soccer-paper-stats">
                  <div><dt>Calls logged</dt><dd>{rec.logged}</dd></div>
                  <div><dt>Picks</dt><dd>{rec.picks}{rec.pending ? ` (${rec.pending} open)` : ""}</dd></div>
                  <div><dt>Record</dt><dd>{rec.wins}–{rec.losses}</dd></div>
                  <div><dt>Units</dt><dd>{rec.units >= 0 ? "+" : ""}{rec.units.toFixed(2)}</dd></div>
                  <div><dt>ROI</dt><dd>{rec.roi === null ? "—" : pct(rec.roi)}</dd></div>
                  <div>
                    <dt>Log loss, model vs book</dt>
                    <dd>{rec.logLoss ? `${rec.logLoss.model.toFixed(3)} vs ${rec.logLoss.market.toFixed(3)} (${rec.logLoss.matches})` : "—"}</dd>
                  </div>
                </dl>
                <p className="soccer-paper-note">Model history: {data.history} matches. Lower log loss is better; the model needs to beat the book over hundreds of matches before anything here means much.</p>
                {!data.trades.length ? (
                  <p>No calls logged yet. The first ones arrive with the next Premier League round.</p>
                ) : (
                  <div className="soccer-paper-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Kickoff (ET)</th><th>Match</th><th>Model over</th><th>Book over</th><th>Price (O/U)</th><th>Pick</th><th>Result</th><th>Units</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.trades.map((t) => {
                          const m = marketOver(t);
                          return (
                            <tr key={t.game_id}>
                              <td>{when(t.kickoff)}</td>
                              <td>
                                {t.home} v {t.away}
                                <small>{t.lineups_confirmed ? "XIs confirmed" : "XIs not out"} · exp. goals {t.lam_home.toFixed(2)}–{t.lam_away.toFixed(2)}</small>
                              </td>
                              <td>{pct(t.p_over)}</td>
                              <td>{m === null ? "—" : pct(m)}</td>
                              <td>{t.ref_book ? `${american(t.ref_over)} / ${american(t.ref_under)} ${t.ref_book}` : "No price"}</td>
                              <td>{t.pick ? `${t.pick} (${pct(t.edge!)})` : "—"}</td>
                              <td>{t.result ? `${t.hg}–${t.ag} ${t.result}` : "Pending"}</td>
                              <td>{t.profit === null ? "—" : (t.profit >= 0 ? "+" : "") + t.profit.toFixed(2)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
    </Shell>
  );
}
