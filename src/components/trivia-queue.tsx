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
import "./trivia-queue.css";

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
      <section className="hq tq">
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
            <div className="tq-tabs" role="tablist" aria-label="Status">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className="tq-tab"
                  onClick={() => {
                    setRows(null);
                    setTab(t.key);
                  }}
                >
                  {t.label}
                </button>
              ))}
              <button type="button" className="tq-tab refresh" onClick={() => void load(tab)}>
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
                <article key={r.id} className="tq-card" data-status={r.status}>
                  <header className="tq-meta">
                    <span className="tq-sport">{r.sport.toUpperCase()}</span>
                    <span>
                      {r.source_url ? (
                        <a href={r.source_url} {...ext}>
                          {r.source_label}
                        </a>
                      ) : (
                        r.source_label
                      )}{" "}
                      · {r.license}
                    </span>
                  </header>
                  <h3 className="tq-prompt">{r.prompt}</h3>
                  <ul className="tq-choices" aria-label="Choices">
                    {r.choices.map((c, i) => (
                      <li key={i} className={i === r.correct_index ? "tq-right" : undefined}>
                        {c}
                        {i === r.correct_index && <span className="tq-mark"> ✓ marked correct</span>}
                      </li>
                    ))}
                  </ul>
                  {r.explanation ? <p className="tq-why">{r.explanation}</p> : null}
                  <div className="tq-actions">
                    {r.status !== "approved" && (
                      <button type="button" className="tq-btn gold" disabled={busy === r.id} onClick={() => void review(r.id, true)}>
                        Approve
                      </button>
                    )}
                    {r.status !== "rejected" && (
                      <button type="button" className="tq-btn" disabled={busy === r.id} onClick={() => void review(r.id, false)}>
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
