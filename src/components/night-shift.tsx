"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Ledger } from "../../scripts/night/ledger";
import type { historicalBrief } from "../../scripts/night/history";
type History = ReturnType<typeof historicalBrief>;
type View = ReturnType<Ledger["view"]> & { archive: History };
function clock(value: string) {
  return new Date(value).toISOString().slice(11, 19) + " UTC";
}
function DealerHistory({ archive }: { archive: History }) {
  const [selected, select] = useState(0);
  const current = archive.cases[selected];
  const { last, first } = current;
  const data = last.evidence;
  return (
    <section
      aria-label="Historical Dealer evidence"
      style={{
        overflowWrap: "anywhere",
        borderBottom: "1px solid #69847b",
        paddingBottom: 20,
        marginBottom: 18,
      }}
    >
      <small>NBA THREE-POINT VOLUME · READ ONLY</small>
      <h3>Historical morning brief</h3>
      <p>
        15:35 UTC deadline · Eastern slate. Receipt availability starts at
        capture. Root cause unverified.
      </p>
      {archive.cases.map((item, i) => (
        <p key={item.last.id}>
          <a
            href={"#" + item.ref}
            aria-current={selected === i ? "true" : undefined}
            onClick={() => select(i)}
          >
            {item.last.id}
          </a>
          {" · "}
          {item.outcome}
          {item.last.review === "verified" && item.last.evidence?.posts[0] && (
            <> · {clock(item.last.evidence.posts[0].publishedAt)}</>
          )}
        </p>
      ))}
      <small>
        Captured {archive.cutoff.slice(0, 10)} · {clock(archive.cutoff)}
      </small>
      <div
        id={current.ref}
        style={{
          scrollMarginTop: 100,
          marginTop: 14,
          background: "rgba(112,155,148,0.10)",
          borderRadius: 12,
          padding: 14,
        }}
      >
        <strong>
          {last.id} · {last.status}
        </strong>
        <p>
          At deadline · {first.status} · {first.reason}
        </p>
        <p>
          At capture · {last.reason}. Cause {last.cause}.
        </p>
        {data && (
          <>
            <b>Job {data.jobId} · 14:20 and 15:20 UTC</b>
            {data.runs.map((a) => (
              <p key={a.attemptId}>
                Attempt {a.attemptId} · {a.status}
                <br />
                {clock(a.startedAt)} to {a.completedAt && clock(a.completedAt)}
              </p>
            ))}
            <p>
              Journal · {data.journal?.status} ·{" "}
              {data.journal && clock(data.journal.observedAt)}
            </p>
            <p>
              Schedule feed ·{" "}
              {data.scheduleFeedAt ? clock(data.scheduleFeedAt) : "unavailable"}
            </p>
            {data.posts.map((x) => (
              <p key={x.id}>
                Card · {clock(x.publishedAt)}
                <br />
                SHA-256 · {x.id.slice(0, 16)}…
              </p>
            ))}
          </>
        )}
        <p>{last.next}</p>
        <details>
          <summary>Source receipts and review</summary>
          <p>{last.sources.join(" · ")}</p>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {JSON.stringify(current, null, 2)}
          </pre>
        </details>
      </div>
    </section>
  );
}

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
      <h2>Night Shift</h2>
      {view && <DealerHistory archive={view.archive} />}
      <small>ISOLATED RULE LAB · SYNTHETIC REPLAY ONLY</small>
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
