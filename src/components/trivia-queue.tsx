"use client";
/**
 * Zone trivia approval queue (Mike, Dec 28: imported trivia goes through the approve screen).
 * Imported questions land as pending; nothing is drawn for The Zone until an admin approves it
 * here. Approved questions can be taken down; a question already drawn for today stays today's.
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { Shell } from "./ui";
import "./headline-queue.css";

type Status = "pending" | "approved" | "rejected";
type Row = {
  id: string;
  sport: string;
  prompt: string;
  choices: string[];
  correct_index: number;
  explanation: string | null;
  source_label: string;
  source_url: string | null;
  license: string;
  origin: string;
  status: Status;
  created_at: string;
};
const ext = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;
const TABS: { key: Status; label: string }[] = [
  { key: "pending", label: "Waiting for review" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

export default function TriviaQueue() {
  const admin = useIsAdmin();
  const [tab, setTab] = useState<Status>("pending");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async (status: Status) => {
    setError(null);
    const r = await supabase.rpc("zone_trivia_queue", { p_status: status, p_limit: 200 });
    if (r.error || !Array.isArray(r.data)) {
      setRows(null);
      setError("The queue could not load. Please retry.");
      return;
    }
    setRows(r.data as Row[]);
  }, []);
  useEffect(() => {
    if (admin) void load(tab);
  }, [admin, tab, load]);
  const review = async (id: string, approve: boolean) => {
    setBusy(id);
    setError(null);
    const r = await supabase.rpc("zone_trivia_review", { p_id: id, p_approve: approve });
    if (r.error) setError("That did not save. Refresh and try again.");
    else setRows((list) => list?.filter((x) => x.id !== id) ?? null);
    setBusy(null);
  };
  return (
    <Shell active="admin">
      <section className="hq">
        <span className="eyebrow">ADMIN · NOTHING SHOWS WITHOUT APPROVAL</span>
        <h1>Zone trivia</h1>
        {admin === null ? (
          <p role="status">Checking admin access…</p>
        ) : !admin ? (
          <p>An MFA-verified admin account is required.</p>
        ) : (
          <>
            <p className="hq-note">
              Imported questions wait here. Check the question reads well, the marked answer is right and
              the other choices are wrong, then approve. The Zone draws one approved question each day at
              random and does not repeat it within a year. Members see the answer and the source credit only
              after they answer.
            </p>
            <div role="tablist" aria-label="Status" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={tab === t.key ? "vq-btn" : "vq-btn ghost"}
                  onClick={() => {
                    setRows(null);
                    setTab(t.key);
                  }}
                >
                  {t.label}
                </button>
              ))}
              <button type="button" className="vq-btn ghost" onClick={() => void load(tab)}>
                Refresh
              </button>
            </div>
            {error ? <p role="alert">{error}</p> : null}
            {!rows ? (
              !error && <p role="status">Loading…</p>
            ) : rows.length === 0 ? (
              <p className="hq-note">
                {tab === "pending" ? "Nothing waiting for review." : "None yet."}
              </p>
            ) : (
              rows.map((r) => (
                <article key={r.id} className="hq-row" data-status={r.status === "pending" ? "draft" : r.status}>
                  <p className="hq-note">
                    {r.sport.toUpperCase()} · {r.origin === "opentdb" ? "Open Trivia DB" : r.origin} ·{" "}
                    {r.source_url ? (
                      <a href={r.source_url} {...ext}>
                        {r.source_label}
                      </a>
                    ) : (
                      r.source_label
                    )}{" "}
                    · {r.license}
                  </p>
                  <h3>{r.prompt}</h3>
                  <ol type="A">
                    {r.choices.map((c, i) => (
                      <li key={i}>
                        {i === r.correct_index ? <b>{c} ✓ marked correct</b> : c}
                      </li>
                    ))}
                  </ol>
                  {r.explanation ? <p className="hq-note">{r.explanation}</p> : null}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {r.status !== "approved" && (
                      <button
                        type="button"
                        className="vq-btn"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, true)}
                      >
                        Approve
                      </button>
                    )}
                    {r.status !== "rejected" && (
                      <button
                        type="button"
                        className="vq-btn ghost"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, false)}
                      >
                        {r.status === "approved" ? "Take down" : "Reject"}
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </>
        )}
      </section>
    </Shell>
  );
}
