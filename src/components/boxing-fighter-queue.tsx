"use client";
/**
 * Boxing fighter approval queue (Mike, Dec 12). boxing-fighters matches each fighter on the desk
 * to one Wikidata person (exact name, a boxer, kickboxer or MMA fighter) with an English Wikipedia
 * article and/or a freely licensed Commons photo. Nothing from a match shows on /boxing until an
 * MFA-verified admin checks it is the right fighter and approves it here.
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { fighterChecks } from "@/lib/boxing-checks";
import { Shell } from "./ui";
import "./headline-queue.css";

type Profile = {
  division?: string | null;
  record?: { wins: number; losses: number; draws: number; ko: number | null } | null;
  height?: string | null;
  reach?: string | null;
  stance?: string | null;
  born?: string | null;
  from?: string | null;
  fights?: {
    no?: number | null;
    result: string;
    opponent: string;
    method: string | null;
    date: string | null;
    record?: string | null;
  }[];
  flags?: string[];
};
type Row = {
  id: string;
  name: string;
  status: "pending" | "approved" | "rejected";
  wikidata_id: string;
  wikidata_label: string | null;
  wikidata_description: string | null;
  wiki_url: string | null;
  profile: Profile | null;
  file_page: string | null;
  thumb_url: string | null;
  license: string | null;
  author: string | null;
  restrictions: string | null;
  checked_at: string;
};
const ext = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;
const FLAG: Record<string, string> = {
  record_mismatch: "Infobox record and record table disagree (the table is used)",
};

export default function BoxingFighterQueue() {
  const admin = useIsAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unmatched, setUnmatched] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await supabase.rpc("boxing_fighter_queue");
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
    const row = rows?.find((r) => r.id === id);
    const warnings = action === "approve" ? fighterChecks(row?.profile) : [];
    if (
      warnings.length &&
      !window.confirm(
        `${row?.name}: ${warnings.length} check${warnings.length === 1 ? "" : "s"} failed.\n\n${warnings.join("\n")}\n\nApprove anyway? Their record will show on /boxing.`,
      )
    )
      return;
    setBusy(id);
    setError(null);
    const r = await supabase.rpc("boxing_fighter_review", {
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
        <h1>Boxing fighters</h1>
        {admin === null ? (
          <p role="status">Checking admin access…</p>
        ) : !admin ? (
          <p>An MFA-verified admin account is required.</p>
        ) : (
          <>
            <p className="hq-note">
              Each fighter on the boxing desk is matched to Wikidata by exact name, only when exactly one boxer,
              kickboxer or MMA fighter has that name. Open the Wikipedia article and check it is the same fighter (the
              division, country and recent opponents should fit the fight on the desk) before approving. Approving
              shows their record, last fights, tale of the tape and photo (if any) on /boxing with credit; the record
              then refreshes from the same article every 3 days. A “personality” note means the photo must not suggest
              the fighter endorses anything.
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
                    <Entry key={r.id} r={r}>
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
                    </Entry>
                  ))
                ) : (
                  <p className="hq-note">Nothing waiting. New fighters are looked up every 15 minutes.</p>
                )}
                <h2>Live on /boxing ({live.length})</h2>
                {live.length ? (
                  live.map((r) => (
                    <Entry key={r.id} r={r}>
                      <button
                        type="button"
                        className="vq-btn ghost"
                        disabled={busy === r.id}
                        onClick={() => void review(r.id, "reject")}
                      >
                        Take down
                      </button>
                    </Entry>
                  ))
                ) : (
                  <p className="hq-note">No fighters approved yet. The desk shows names and initials.</p>
                )}
                <p className="hq-note">
                  {unmatched} fighter{unmatched === 1 ? "" : "s"} had no single match with an article or free photo
                  and keep initials (tried again weekly).
                </p>
                {rejected.length ? (
                  <details className="hq-rejected">
                    <summary>Recently rejected ({rejected.length})</summary>
                    {rejected.map((r) => (
                      <Entry key={r.id} r={r} />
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

function Entry({ r, children }: { r: Row; children?: React.ReactNode }) {
  const p = r.profile;
  const rec = p?.record;
  const last = p?.fights?.[0];
  const checks = r.status === "rejected" ? [] : fighterChecks(p);
  return (
    <article className="hq-row" data-status={r.status === "pending" ? "draft" : r.status}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {r.thumb_url ? (
          <img
            src={r.thumb_url}
            alt={`Candidate photo for ${r.name}`}
            width={96}
            height={128}
            loading="lazy"
            referrerPolicy="no-referrer"
            style={{ objectFit: "cover", borderRadius: 8, flex: "none" }}
          />
        ) : null}
        <div style={{ minWidth: 0, display: "grid", gap: 4 }}>
          <b>{r.name}</b>
          <span>
            Wikidata:{" "}
            <a href={`https://www.wikidata.org/wiki/${r.wikidata_id}`} {...ext}>
              {r.wikidata_label ?? r.wikidata_id}
            </a>
            {r.wikidata_description ? ` · ${r.wikidata_description}` : ""}
            {r.wiki_url ? (
              <>
                {" · "}
                <a href={r.wiki_url} {...ext}>
                  Wikipedia article
                </a>
              </>
            ) : null}
          </span>
          {p ? (
            <small className="hq-meta">
              {[
                rec ? `${rec.wins}-${rec.losses}-${rec.draws}${rec.ko !== null ? ` (${rec.ko} KO)` : ""}` : null,
                p.division,
                p.height,
                p.reach ? `${p.reach} reach` : null,
                p.stance,
                p.born ? `born ${p.born}` : null,
                p.from,
              ]
                .filter(Boolean)
                .join(" · ")}
              {last
                ? ` · Last: ${last.result} vs ${last.opponent}${last.method ? ` (${last.method})` : ""}${last.date ? `, ${last.date}` : ""}`
                : ""}
            </small>
          ) : (
            <small className="hq-meta">No Wikipedia profile: photo only.</small>
          )}
          {r.file_page ? (
            <small className="hq-meta">
              <a href={r.file_page} {...ext}>
                Commons file
              </a>
              {r.license ? ` · ${r.license}` : ""}
              {r.author ? ` · ${r.author}` : ""}
              {r.restrictions ? ` · Note: ${r.restrictions}` : ""}
            </small>
          ) : null}
          {checks.length ? (
            <div className="hq-checks" role="note" data-checks={checks.length}>
              <b>Needs a closer look:</b>
              <ul>
                {checks.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {p?.flags?.length ? (
            <small className="hq-meta" role="note">
              Check: {p.flags.map((f) => FLAG[f] ?? f).join("; ")}
            </small>
          ) : null}
        </div>
      </div>
      {children ? <div className="hq-actions">{children}</div> : null}
    </article>
  );
}
