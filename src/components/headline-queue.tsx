"use client";
/**
 * Home headlines approval queue (Mike, Dec 12). Drafts come from final box scores, final scores
 * with closing prices, and schedules; nothing reaches Home until an MFA-verified admin approves it
 * here. Admins can edit the wording before approving, reject, take a live headline down, or write
 * their own with a source link (which still needs approving).
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { KIND_LABEL, SPORT_LABEL, type HeadlineKind, type HeadlineSport } from "@/lib/home-headlines";
import { Shell } from "./ui";
import "./headline-queue.css";

type Row = {
  id: string;
  kind: HeadlineKind;
  sport: HeadlineSport;
  status: "draft" | "approved" | "rejected";
  headline: string;
  dek: string | null;
  link: string | null;
  source_url: string | null;
  publish_until: string;
  created_at: string;
  reviewed_at: string | null;
};
const when = (s: string) =>
  new Date(s).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const SPORTS: HeadlineSport[] = ["nba", "nhl", "ncaab", "soccer", "nfl", "other"];

export default function HeadlineQueue() {
  const admin = useIsAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await supabase.rpc("headline_queue");
      if (r.error || !Array.isArray(r.data)) throw Error("load");
      setRows(r.data as Row[]);
    } catch {
      setRows(null);
      setError("The queue could not load. Please retry.");
    }
  }, []);
  useEffect(() => {
    if (admin) void load();
  }, [admin, load]);
  const act = async (fn: () => PromiseLike<{ error: unknown }>, fail: string) => {
    setError(null);
    const r = await fn();
    if (r.error) setError(fail);
    await load();
  };
  const drafts = rows?.filter((r) => r.status === "draft") ?? [];
  const live = rows?.filter((r) => r.status === "approved") ?? [];
  const rejected = rows?.filter((r) => r.status === "rejected") ?? [];
  return (
    <Shell active="admin">
      <section className="hq">
        <span className="eyebrow">ADMIN · NOTHING PUBLISHES WITHOUT APPROVAL</span>
        <h1>Home headlines</h1>
        {admin === null ? (
          <p role="status">Checking admin access…</p>
        ) : !admin ? (
          <p>An MFA-verified admin account is required.</p>
        ) : (
          <>
            <p className="hq-note">
              Drafts are written every 30 minutes from final box scores (40+ points, triple-doubles, 30+ well over a
              player’s average, NHL hat tricks), upsets by closing FanDuel price, and the next day’s best-record NBA
              matchup. Check each against its source before approving. Up to six approved headlines show at the top of
              Home until their window closes.
            </p>
            <button type="button" className="vq-btn ghost" onClick={() => void load()}>
              Refresh
            </button>
            {error ? <p role="alert">{error}</p> : null}
            <Compose onCreated={load} onError={setError} />
            {!rows ? (
              !error && <p role="status">Loading…</p>
            ) : (
              <>
                <h2>Waiting for review ({drafts.length})</h2>
                {drafts.length ? (
                  drafts.map((r) => (
                    <Draft
                      key={r.id}
                      r={r}
                      onApprove={(headline, dek) =>
                        act(
                          () => supabase.rpc("headline_review", { p_id: r.id, p_action: "approve", p_headline: headline, p_dek: dek }),
                          "Could not approve: check the headline is 8–90 characters and still inside its window.",
                        )
                      }
                      onReject={() =>
                        act(() => supabase.rpc("headline_review", { p_id: r.id, p_action: "reject" }), "Could not reject.")
                      }
                    />
                  ))
                ) : (
                  <p className="hq-note">No drafts right now. New ones arrive after games finish.</p>
                )}
                <h2>Live on Home ({live.length})</h2>
                {live.length ? (
                  live.map((r) => (
                    <article key={r.id} className="hq-row" data-status="approved">
                      <Meta r={r} />
                      <b>{r.headline}</b>
                      {r.dek ? <p>{r.dek}</p> : null}
                      <div className="hq-actions">
                        <button
                          type="button"
                          className="vq-btn ghost"
                          onClick={() =>
                            act(() => supabase.rpc("headline_review", { p_id: r.id, p_action: "reject" }), "Could not take it down.")
                          }
                        >
                          Take down
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <p className="hq-note">Nothing live. Home shows its usual hero.</p>
                )}
                {rejected.length ? (
                  <details className="hq-rejected">
                    <summary>Recently rejected ({rejected.length})</summary>
                    {rejected.map((r) => (
                      <article key={r.id} className="hq-row" data-status="rejected">
                        <Meta r={r} />
                        <b>{r.headline}</b>
                      </article>
                    ))}
                  </details>
                ) : null}
              </>
            )}
          </>
        )}
      </section>
    </Shell>
  );
}

function Meta({ r }: { r: Row }) {
  return (
    <small className="hq-meta">
      {KIND_LABEL[r.kind]} · {SPORT_LABEL[r.sport]} · until {when(r.publish_until)} ET
      {r.source_url ? (
        <>
          {" · "}
          <a href={r.source_url} target="_blank" rel="noopener noreferrer nofollow">
            Source
          </a>
        </>
      ) : null}
    </small>
  );
}

function Draft({
  r,
  onApprove,
  onReject,
}: {
  r: Row;
  onApprove: (headline: string, dek: string) => Promise<void>;
  onReject: () => Promise<void>;
}) {
  const [headline, setHeadline] = useState(r.headline);
  const [dek, setDek] = useState(r.dek ?? "");
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="hq-row" data-status="draft">
      <Meta r={r} />
      <label>
        Headline <small>{headline.trim().length}/90</small>
        <input value={headline} maxLength={90} onChange={(e) => setHeadline(e.target.value)} />
      </label>
      <label>
        Detail line
        <input value={dek} maxLength={160} onChange={(e) => setDek(e.target.value)} />
      </label>
      <div className="hq-actions">
        <button
          type="button"
          className="vq-btn"
          disabled={busy || headline.trim().length < 8}
          onClick={run(() => onApprove(headline.trim(), dek.trim()))}
        >
          Approve
        </button>
        <button type="button" className="vq-btn ghost" disabled={busy} onClick={run(onReject)}>
          Reject
        </button>
      </div>
    </article>
  );
}

function Compose({ onCreated, onError }: { onCreated: () => Promise<void>; onError: (s: string) => void }) {
  const [f, setF] = useState({ headline: "", dek: "", sport: "other", source_url: "", link: "", hours: "24" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const ready = f.headline.trim().length >= 8 && /^https:\/\/\S{4,}$/.test(f.source_url.trim());
  return (
    <details className="hq-compose">
      <summary>Write a headline</summary>
      <p className="hq-note">
        A source link is required. It goes into the queue as a draft and still needs approving. Use your own words;
        don’t paste a news site’s headline or photo.
      </p>
      <label>
        Headline <small>{f.headline.trim().length}/90</small>
        <input value={f.headline} maxLength={90} onChange={set("headline")} />
      </label>
      <label>
        Detail line
        <input value={f.dek} maxLength={160} onChange={set("dek")} />
      </label>
      <div className="hq-grid">
        <label>
          Sport
          <select value={f.sport} onChange={set("sport")}>
            {SPORTS.map((s) => (
              <option key={s} value={s}>
                {SPORT_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Show for (hours, up to 168)
          <input type="number" min={1} max={168} value={f.hours} onChange={set("hours")} />
        </label>
      </div>
      <label>
        Source link (https)
        <input type="url" value={f.source_url} placeholder="https://" onChange={set("source_url")} />
      </label>
      <label>
        Link on Vegas Quant (optional, e.g. /nba)
        <input value={f.link} placeholder="/nba" onChange={set("link")} />
      </label>
      <button
        type="button"
        className="vq-btn"
        disabled={busy || !ready}
        onClick={async () => {
          setBusy(true);
          const r = await supabase.rpc("headline_create", {
            p: { ...f, hours: Number(f.hours) || 24 },
          });
          setBusy(false);
          if (r.error) onError("Could not save: check the headline length, the https source link and the in-app link.");
          else {
            setF({ headline: "", dek: "", sport: "other", source_url: "", link: "", hours: "24" });
            await onCreated();
          }
        }}
      >
        Add to queue
      </button>
    </details>
  );
}
