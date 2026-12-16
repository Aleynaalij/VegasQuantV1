"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ledger } from "../../scripts/night/ledger";
type View = ReturnType<Ledger["view"]>;
export function NightShift() {
  const [view, set] = useState<View>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(false);
  async function send(action: string) {
    wait(true);
    try {
      if (location.origin !== "http://127.0.0.1:3129") throw Error();
      const result = await supabase.rpc("night_shift", {
        action,
        hash: view?.hash ?? "",
      });
      if (result.error || !result.data) throw Error();
      set(result.data);
      fail(false);
    } catch {
      set(undefined);
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void send("view");
  }, []);
  const p = view?.proposal;
  const button = (label: string) => (
    <button
      key={label}
      type="button"
      disabled={busy}
      onClick={() => void send(label.toLowerCase())}
    >
      {label}
    </button>
  );
  return (
    <section
      aria-label="Night Shift"
      style={{
        border: "1px solid #69847b",
        borderRadius: 16,
        padding: 16,
        overflowWrap: "anywhere",
        minWidth: 0,
      }}
    >
      <small>BLACKBOX · SYNTHETIC REPLAY ONLY</small>
      <h2>Night Shift</h2>
      {error && (
        <p role="alert">Refresh failed. Check your session. {button("View")}</p>
      )}
      {view && (
        <>
          <strong role="status">
            {view.phase} · {view.rule}
            {view.phase === "Applied" && view.runs > 0
              ? " · Next run complete"
              : ""}
          </strong>
          <p>{view.brief}</p>
          {view.phase === "Rolled back" && (
            <p>
              Prior rule restored. Replay to refresh the last measured results.
            </p>
          )}
          <details>
            <summary>Evidence and independent review</summary>
            {view.findings.map(({ packet: f, review }) => (
              <details key={f.id}>
                <summary>
                  {f.id} · {f.status} · {review}
                </summary>
                <p>
                  {f.investigator} · {f.cause} · {f.next}
                </p>
                <p>
                  Deadline {f.deadline} · Checked {f.asOf}
                </p>
                <p>{f.sources.join(" · ")}</p>
                <pre
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {JSON.stringify(f.receipt, null, 2)}
                </pre>
              </details>
            ))}
          </details>
          {p && (
            <>
              <h3>
                Revision {p.revision} · {p.incident}
              </h3>
              <p>
                Flag a confirmed FAILED journal with no Dealer card at the
                15-minute deadline. Remove the extra 10-minute wait for failures
                only. Keep the wait for WAITING jobs.
              </p>
              {(["history", "holdout"] as const).map((k) => {
                const { before: b, after: a } = p[k];
                return (
                  <div key={k}>
                    <b>{k === "history" ? "History" : "Holdout"}</b> · misses{" "}
                    {b.misses} → {a.misses} · false alarms {b.falseAlarms} →{" "}
                    {a.falseAlarms} · minutes after deadline {b.minutes} →{" "}
                    {a.minutes}
                  </div>
                );
              })}
              <p>
                Replay scope · local detection only. No publishing or retries.
              </p>
              <small>SHA-256 · {view.hash}</small>
              {view.phase === "Approved" && view.approval && (
                <p>Expires {new Date(view.approval.until).toISOString()}</p>
              )}
            </>
          )}
          <div
            className="vq-help-actions"
            style={{ flexWrap: "wrap", scrollMarginBlock: 100 }}
          >
            {view.phase === "Review" && [button("Approve"), button("Reject")]}
            {view.phase === "Approved" && [
              button("Apply"),
              button("Reject"),
              button("Expire"),
            ]}
            {view.phase === "Expired" && button("Resubmit")}
            {button("Replay")}
            {view.phase === "Applied" && button("Rollback")}
          </div>
          <details>
            <summary>Decision journal</summary>
            {view.history.map((e) => (
              <details key={String(e.version)}>
                <summary>
                  #{String(e.version)} · {String(e.action)} ·{" "}
                  {new Date(Number(e.at)).toISOString()}
                </summary>
                <pre
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {JSON.stringify(JSON.parse(String(e.detail)), null, 2)}
                </pre>
              </details>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
