"use client";
/**
 * Boxing headshot approval queue (Mike, Dec 12). boxing-headshots matches each fighter on the
 * desk to one Wikidata fighter with a freely licensed Commons photo; nothing shows on /boxing until
 * an MFA-verified admin checks the photo is the right fighter and approves it here.
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { Shell } from "./ui";
import "./headline-queue.css";

type Row = {
  id: string;
  name: string;
  status: "pending" | "approved" | "rejected";
  wikidata_id: string;
  wikidata_label: string | null;
  wikidata_description: string | null;
  file_page: string;
  thumb_url: string;
  license: string;
  license_url: string | null;
  author: string | null;
  restrictions: string | null;
};
const ext = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;

export default function BoxingPhotoQueue() {
  const admin = useIsAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unmatched, setUnmatched] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await supabase.rpc("boxing_headshot_queue");
      if (r.error || !Array.isArray(r.data?.rows)) throw Error("load");
      setRows(r.data.rows as Row[]);
      setUnmatched(Number(r.data.unmatched) || 0);
    } catch {
      setRows(null);
      setError("The queue could not load. Please retry.");
    }
  }, []);
  useEffect(() => {
    if (admin) void load();
  }, [admin, load]);
  const review = async (id: string, action: "approve" | "reject") => {
    setBusy(id);
    setError(null);
    const r = await supabase.rpc("boxing_headshot_review", {
      p_id: id,
      p_action: action,
    });
    if (r.error) setError("That did not save. Refresh and try again.");
    await load();
    setBusy(null);
  };
  const pending = rows?.filter((r) => r.status === "pending") ?? [];
  const live = rows?.filter((r) => r.status === "approved") ?? [];
  const rejected = rows?.filter((r) => r.status === "rejected") ?? [];
  return (
    <Shell active="admin">
      <section className="hq">
        <span className="eyebrow">ADMIN · NOTHING SHOWS WITHOUT APPROVAL</span>
        <h1>Boxing headshots</h1>
        {admin === null ? (
          <p role="status">Checking admin access…</p>
        ) : !admin ? (
          <p>An MFA-verified admin account is required.</p>
        ) : (
          <>
            <p className="hq-note">
              Each fighter on the boxing desk is matched to Wikidata by exact name, and only when exactly one boxer, kickboxer or MMA fighter
              has that name and a freely licensed Commons photo. Open the Wikidata entry and check it is the same
              fighter (weight class, country, the card they are on) before approving. Approved photos show on /boxing
              with the photographer’s credit. A “personality” note means the photo must not suggest the fighter
              endorses anything.
            </p>
            <button type="button" className="vq-btn ghost" onClick={() => void load()}>
              Refresh
            </button>
            {error ? <p role="alert">{error}</p> : null}
            {!rows ? (
              !error && <p role="status">Loading…</p>
            ) : (
              <>
                <h2>Waiting for review ({pending.length})</h2>
                {pending.length ? (
                  pending.map((r) => (
                    <Photo key={r.id} r={r}>
                      <button
                        type="button"
                        className="vq-btn"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, "approve")}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="vq-btn ghost"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, "reject")}
                      >
                        Wrong fighter / reject
                      </button>
                    </Photo>
                  ))
                ) : (
                  <p className="hq-note">Nothing waiting. New fighters are looked up every 15 minutes.</p>
                )}
                <h2>Live on /boxing ({live.length})</h2>
                {live.length ? (
                  live.map((r) => (
                    <Photo key={r.id} r={r}>
                      <button
                        type="button"
                        className="vq-btn ghost"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, "reject")}
                      >
                        Take down
                      </button>
                    </Photo>
                  ))
                ) : (
                  <p className="hq-note">No photos live yet. Fighters show initials.</p>
                )}
                <p className="hq-note">
                  {unmatched} fighter{unmatched === 1 ? "" : "s"} had no single match with a free photo and keep
                  initials (tried again weekly).
                </p>
                {rejected.length ? (
                  <details className="hq-rejected">
                    <summary>Recently rejected ({rejected.length})</summary>
                    {rejected.map((r) => (
                      <Photo key={r.id} r={r} />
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

function Photo({ r, children }: { r: Row; children?: React.ReactNode }) {
  return (
    <article className="hq-row" data-status={r.status === "pending" ? "draft" : r.status}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <img
          src={r.thumb_url}
          alt={`Candidate photo for ${r.name}`}
          width={96}
          height={128}
          loading="lazy"
          referrerPolicy="no-referrer"
          style={{ objectFit: "cover", borderRadius: 8, flex: "none" }}
        />
        <div style={{ minWidth: 0 }}>
          <b>{r.name}</b>
          <p>
            Wikidata:{" "}
            <a href={`https://www.wikidata.org/wiki/${r.wikidata_id}`} {...ext}>
              {r.wikidata_label ?? r.wikidata_id}
            </a>
            {r.wikidata_description ? ` · ${r.wikidata_description}` : ""}
          </p>
          <small className="hq-meta">
            <a href={r.file_page} {...ext}>
              Commons file
            </a>
            {" · "}
            {r.license}
            {r.author ? ` · ${r.author}` : ""}
            {r.restrictions ? ` · Note: ${r.restrictions}` : ""}
          </small>
        </div>
      </div>
      {children ? <div className="hq-actions">{children}</div> : null}
    </article>
  );
}
