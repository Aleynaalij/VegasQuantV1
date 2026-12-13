"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Shell } from "@/components/ui";
import { supabase } from "@/lib/supabase";
import { useIsAdmin } from "@/lib/use-admin";
import { categoryLabel } from "@/lib/contract-intelligence";
import {
  CAP_TREATMENTS,
  CATEGORIES,
  MEASURES,
  QUEUE_REASON,
  SOURCE_KINDS,
  SOURCE_KIND_LABEL,
  canPublish,
  publishBlock,
  parseContract,
  parseIncentive,
  parseLink,
  parsePlayer,
  parseSource,
  type Form,
  type PlayerRow,
  type SourceRow,
} from "@/lib/contract-registry";
import "@/app/contract-intelligence.css";

/**
 * Contract Intelligence registry: admin entry and review queue. Every write goes through the
 * signed-in admin's own session, so the database's row-level security and guards decide: records
 * start unverified, verification is derived from linked sources, and only a verified, recently
 * checked incentive on an active contract can be published.
 */

type QueueRow = {
  id: string;
  season: number;
  category: string;
  measure: string;
  threshold: number | null;
  payout_usd: number | null;
  verification_status: string;
  incentive_status: string;
  published: boolean;
  last_verified_at: string | null;
  reason: string | null;
  player: string;
  team: string;
  contractStatus: string;
};
type ContractOption = { id: string; team: string; effective_from: string; effective_to: string; status: string };

const formOf = (e: FormEvent<HTMLFormElement>): Form => {
  const out: Form = {};
  new FormData(e.currentTarget).forEach((v, k) => (out[k] = typeof v === "string" ? v : undefined));
  return out;
};
const money = (n: number | null) => (n == null ? "undisclosed" : `$${Number(n).toLocaleString("en-US")}`);
const day = (s: string | null) => (s ? s.slice(0, 10) : "never");

export default function ContractRegistry() {
  const admin = useIsAdmin();
  return (
    <Shell active="intelligence">
      {admin !== true ? (
        <section className="ci-gate">
          <h1>{admin === null ? "Checking admin access…" : "Verified admin access required"}</h1>
          {admin === false && (
            <p>
              The registry is admin-only. <Link href="/membership">Sign in with your admin account</Link>.
            </p>
          )}
        </section>
      ) : (
        <Registry />
      )}
    </Shell>
  );
}

function Registry() {
  const [queue, setQueue] = useState<QueueRow[] | null>(null);
  const [published, setPublished] = useState<QueueRow[]>([]);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const COLS =
      "id,season,category,measure,threshold,payout_usd,verification_status,incentive_status,published,last_verified_at,contracts(team,status,contract_players(display_name))";
    type Raw = Omit<QueueRow, "reason" | "player" | "team" | "contractStatus"> & {
      contracts: { team: string; status: string; contract_players: { display_name: string } | null } | null;
    };
    const shape = (data: unknown, reasons: Map<string, string>): QueueRow[] =>
      ((data ?? []) as Raw[]).map(({ contracts, ...r }) => ({
        ...r,
        reason: reasons.get(r.id) ?? null,
        player: contracts?.contract_players?.display_name ?? "—",
        team: contracts?.team ?? "",
        contractStatus: contracts?.status ?? "",
      }));
    // The queue is read in full and its rows fetched by id, so no outstanding review can fall
    // outside a page of recent records (Codex, #340).
    const q = await supabase.from("contract_review_queue").select("id,reason");
    if (q.error) return setMessage({ tone: "error", text: q.error.message });
    const reasons = new Map((q.data ?? []).map((r) => [r.id as string, r.reason as string]));
    const ids = [...reasons.keys()];
    const queued: QueueRow[] = [];
    for (let k = 0; k < ids.length; k += 100) {
      const r = await supabase.from("contract_incentives").select(COLS).in("id", ids.slice(k, k + 100));
      if (r.error) return setMessage({ tone: "error", text: r.error.message });
      queued.push(...shape(r.data, reasons));
    }
    const pub = await supabase
      .from("contract_incentives")
      .select(COLS)
      .eq("published", true)
      .order("updated_at", { ascending: false })
      .limit(500);
    if (pub.error) return setMessage({ tone: "error", text: pub.error.message });
    setQueue(queued.sort((x, y) => x.player.localeCompare(y.player) || x.season - y.season));
    setPublished(shape(pub.data, reasons).filter((r) => !r.reason));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const note = await fn();
      setMessage({ tone: "ok", text: note || label });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
      await load();
    }
  };

  const setFlag = (id: string, patch: Record<string, unknown>, label: string) =>
    run(label, async () => {
      const r = await supabase.from("contract_incentives").update(patch).eq("id", id).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("No change was made (check admin access and MFA).");
    });

  return (
    <div className="ci-page ci-registry">
      <header className="ci-page-head">
        <span className="ci-eyebrow">VEGAS QUANT · CONTRACT INTELLIGENCE · ADMIN</span>
        <h1>Incentive registry</h1>
        <p className="ci-muted">
          Record only what a cited public source states. Leave a threshold or payout blank when it was not disclosed;
          never estimate. Verification comes from the linked sources: a primary source or two independent publishers
          verify it, and any contradicting source pulls it from publication.{" "}
          <Link href="/admin/contract-intelligence">Radar preview</Link>
        </p>
      </header>

      {message && (
        <p className={message.tone === "ok" ? "ci-note ci-note-ok" : "ci-note ci-note-error"} role="status">
          {message.text}
        </p>
      )}

      <section className="ci-panel" aria-labelledby="ci-queue-h">
        <h2 id="ci-queue-h">Review queue</h2>
        {queue === null ? (
          <p className="ci-muted">Loading…</p>
        ) : queue.length === 0 ? (
          <p className="ci-muted">Nothing waiting for review.</p>
        ) : (
          <ul className="ci-queue">
            {queue.map((r) => (
              <QueueItem key={r.id} row={r} busy={busy} run={run} setFlag={setFlag} />
            ))}
          </ul>
        )}
      </section>

      <section className="ci-panel" aria-labelledby="ci-pub-h">
        <h2 id="ci-pub-h">Published</h2>
        {published.length === 0 ? (
          <p className="ci-muted">No incentives are published.</p>
        ) : (
          <ul className="ci-queue">
            {published.map((r) => (
              <li key={r.id}>
                <Summary row={r} />
                <div className="ci-actions">
                  <button type="button" disabled={busy} onClick={() => setFlag(r.id, { published: false }, "Unpublished.")}>
                    Unpublish
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <NewRecord busy={busy} run={run} />
    </div>
  );
}

function Summary({ row }: { row: QueueRow }) {
  return (
    <div className="ci-queue-row">
      <b>
        {row.player} <span className="ci-muted">{row.team}</span>
      </b>
      <span>
        {row.season} · {categoryLabel(row.category).label} ({row.measure.replace("_", " ")}) · threshold{" "}
        {row.threshold == null ? "undisclosed" : Number(row.threshold).toLocaleString("en-US")} · payout {money(row.payout_usd)}
      </span>
      <span className="ci-muted">
        {row.verification_status.replace("_", " ")} · last verified {day(row.last_verified_at)}
        {row.published ? " · published" : ""}
      </span>
      {row.reason && (
        <span className={`ci-reason ci-reason-${publishBlock(row.contractStatus) ? "contract" : row.reason}`}>
          {publishBlock(row.contractStatus) ?? QUEUE_REASON[row.reason] ?? row.reason}
        </span>
      )}
    </div>
  );
}

type Run = (label: string, fn: () => Promise<string | void>) => Promise<void>;

function QueueItem({
  row,
  busy,
  run,
  setFlag,
}: {
  row: QueueRow;
  busy: boolean;
  run: Run;
  setFlag: (id: string, patch: Record<string, unknown>, label: string) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const addSource = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = formOf(e);
    const src = parseSource(f, new Date());
    const link = parseLink(f);
    const errors = [...(src.ok ? [] : src.errors), ...(link.ok ? [] : link.errors)];
    if (!src.ok || !link.ok) return void run("", async () => Promise.reject(new Error(errors.join(" "))));
    void run("Source linked.", async () => {
      const id = await insertSource(src.row);
      const l = await supabase.from("contract_incentive_sources").insert({ incentive_id: row.id, source_id: id, ...link.row });
      if (l.error) throw new Error(l.error.message);
      const v = await supabase.from("contract_incentives").select("verification_status").eq("id", row.id).single();
      setAdding(false);
      return `Source linked. Verification is now: ${String(v.data?.verification_status ?? "unknown").replace("_", " ")}.`;
    });
  };
  return (
    <li>
      <Summary row={row} />
      <div className="ci-actions">
        {canPublish(row.reason ?? "", row.published, row.contractStatus) && (
          <button type="button" className="ci-primary" disabled={busy} onClick={() => setFlag(row.id, { published: true }, "Published.")}>
            Publish
          </button>
        )}
        {row.published && (
          <button type="button" disabled={busy} onClick={() => setFlag(row.id, { published: false }, "Unpublished.")}>
            Unpublish
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
          {adding ? "Cancel" : "Link a source"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirm("Void this incentive? Voiding is permanent; record corrected terms as a new incentive."))
              void setFlag(row.id, { incentive_status: "voided" }, "Voided.");
          }}
        >
          Void
        </button>
      </div>
      {adding && (
        <form className="ci-form" onSubmit={addSource}>
          <SourceFields />
          <LinkFields />
          <button type="submit" className="ci-primary" disabled={busy}>
            Link source
          </button>
        </form>
      )}
    </li>
  );
}

async function insertSource(row: SourceRow) {
  const s = await supabase.from("contract_sources").insert(row).select("id").single();
  if (s.error) throw new Error(`Source: ${s.error.message}`);
  return s.data.id as string;
}

function NewRecord({ busy, run }: { busy: boolean; run: Run }) {
  const [league, setLeague] = useState<"nfl" | "nba">("nfl");
  const [playerId, setPlayerId] = useState("");
  const [contracts, setContracts] = useState<ContractOption[] | null>(null);
  const [known, setKnown] = useState<string | null>(null);
  const [contractChoice, setContractChoice] = useState("new");
  const [errors, setErrors] = useState<string[]>([]);
  // The identity the form currently shows. A lookup answers only if it is still the identity asked
  // about, so a slow reply for one player can never fill in another's contracts (Codex, #340).
  const identity = useRef("nfl|");
  // A source already written for these exact fields, reused when Record is pressed again.
  const lastSource = useRef<{ key: string; id: string } | null>(null);

  // A contract chosen for one player must never carry over to another.
  const forget = (next: string) => {
    identity.current = next;
    setContracts(null);
    setKnown(null);
    setContractChoice("new");
  };
  const lookup = async (select?: string) => {
    const asked = `${league}|${playerId.trim()}`;
    forget(asked);
    const p = await supabase
      .from("contract_players")
      .select("id,display_name,contracts(id,team,effective_from,effective_to,status)")
      .eq("league", league)
      .eq("league_player_id", playerId.trim())
      .maybeSingle();
    if (identity.current !== asked) return;
    if (p.error) return setErrors([p.error.message]);
    setKnown(p.data ? (p.data.display_name as string) : "");
    const list = ((p.data?.contracts ?? []) as ContractOption[]).sort((a, b) => b.effective_from.localeCompare(a.effective_from));
    setContracts(list);
    setContractChoice(select ?? list.find((c) => c.status === "active")?.id ?? "new");
  };

  const sourceFor = async (row: SourceRow) => {
    const key = JSON.stringify({ ...row, retrieved_at: null });
    if (lastSource.current?.key === key) return lastSource.current.id;
    const id = await insertSource(row);
    lastSource.current = { key, id };
    return id;
  };
  const playerFor = async (row: PlayerRow) => {
    const existing = await supabase
      .from("contract_players")
      .select("id")
      .eq("league", row.league)
      .eq("league_player_id", row.league_player_id)
      .maybeSingle();
    if (existing.error) throw new Error(`Player: ${existing.error.message}`);
    if (existing.data) return existing.data.id as string;
    const ins = await supabase.from("contract_players").insert(row).select("id").single();
    if (ins.error) throw new Error(`Player: ${ins.error.message}`);
    return ins.data.id as string;
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formOf(e);
    const now = new Date();
    const player = parsePlayer(f);
    const contract = contractChoice === "new" ? parseContract(f) : null;
    const incentive = parseIncentive(f);
    const source = parseSource(f, now);
    const link = parseLink(f);
    const all = [player, contract, incentive, source, link].flatMap((p) => (p && !p.ok ? p.errors : []));
    setErrors(all);
    if (all.length || !player.ok || !incentive.ok || !source.ok || !link.ok || (contract && !contract.ok)) return;
    const asked = identity.current;

    // Replacing a contract amends the old one and unpublishes its incentives at once, so it is its own
    // single-statement step: it never happens as a side effect of an entry that then fails
    // (Codex, #340). The incentive is recorded on the new contract with a second press.
    if (contract?.row.supersedes) {
      if (!confirm("Record this replacement contract? The current contract becomes amended and its published incentives are unpublished."))
        return;
      void run("Contract replaced.", async () => {
        const pid = await playerFor(player.row);
        const c = await supabase
          .from("contracts")
          .insert({ ...contract.row, player_id: pid, source_id: await sourceFor(source.row) })
          .select("id")
          .single();
        if (c.error) throw new Error(`Contract: ${c.error.message}`);
        if (identity.current === asked) await lookup(c.data.id as string);
        return "Replacement contract recorded; the previous contract is amended. Check the terms and press Record to add the incentive to it.";
      });
      return;
    }

    void run("Recorded.", async () => {
      // Steps run in order. A failure part-way leaves only unverified, unpublished rows behind.
      const sourceId = await sourceFor(source.row);
      const pid = await playerFor(player.row);
      let cid = contractChoice;
      let created = false;
      if (contract) {
        const c = await supabase
          .from("contracts")
          .insert({ ...contract.row, player_id: pid, source_id: sourceId })
          .select("id")
          .single();
        if (c.error) throw new Error(`Contract: ${c.error.message}`);
        cid = c.data.id as string;
        created = true;
      } else {
        // The chosen contract must belong to the player being recorded (Codex, #340).
        const own = await supabase.from("contracts").select("id").eq("id", cid).eq("player_id", pid).maybeSingle();
        if (own.error || !own.data) throw new Error("The chosen contract is not this player's. Look the player up again.");
      }
      const after = created ? " The contract was recorded: look the player up again and choose it." : "";
      const i = await supabase
        .from("contract_incentives")
        .insert({ ...incentive.row, contract_id: cid })
        .select("id")
        .single();
      if (i.error) throw new Error(`Incentive: ${i.error.message}.${after}`);
      const l = await supabase
        .from("contract_incentive_sources")
        .insert({ incentive_id: i.data.id, source_id: sourceId, ...link.row });
      if (l.error) throw new Error(`Source link: ${l.error.message}. The incentive was recorded unverified; link the source from the queue.`);
      const v = await supabase.from("contract_incentives").select("verification_status").eq("id", i.data.id).single();
      form.reset();
      forget("nfl|");
      setLeague("nfl");
      setPlayerId("");
      lastSource.current = null;
      return `Recorded. Verification: ${String(v.data?.verification_status ?? "unknown").replace("_", " ")}. It is in the review queue until published.`;
    });
  };

  return (
    <section className="ci-panel" aria-labelledby="ci-new-h">
      <h2 id="ci-new-h">New incentive</h2>
      <form className="ci-form" onSubmit={submit} noValidate>
        <fieldset>
          <legend>Player</legend>
          <label>
            League
            <select
              name="league"
              value={league}
              onChange={(e) => {
                setLeague(e.target.value as "nfl" | "nba");
                forget(`${e.target.value}|${playerId.trim()}`);
              }}
            >
              <option value="nfl">NFL</option>
              <option value="nba">NBA</option>
            </select>
          </label>
          <label>
            {league === "nfl" ? "GSIS id (nflverse)" : "NBA person id"}
            <input name="league_player_id" value={playerId} onChange={(e) => {
                setPlayerId(e.target.value);
                forget(`${league}|${e.target.value.trim()}`);
              }}
              required
            />
          </label>
          <button type="button" onClick={() => void lookup()} disabled={busy || !playerId.trim()}>
            Look up
          </button>
          {known !== null && <p className="ci-muted">{known ? `On file: ${known}` : "New player."}</p>}
          <label>
            Name
            <input name="display_name" defaultValue={known ?? ""} key={known ?? "new"} required maxLength={80} />
          </label>
          <label>
            ESPN id (optional)
            <input name="espn_id" inputMode="numeric" />
          </label>
        </fieldset>

        <fieldset>
          <legend>Contract</legend>
          {contracts && contracts.length > 0 && (
            <label>
              Contract
              <select value={contractChoice} onChange={(e) => setContractChoice(e.target.value)}>
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.team} {c.effective_from} → {c.effective_to} ({c.status})
                  </option>
                ))}
                <option value="new">New contract</option>
              </select>
            </label>
          )}
          {contractChoice === "new" && (
            <>
              <label>
                Team
                <input name="team" required maxLength={3} placeholder="KC" />
              </label>
              <label>
                Signed (optional)
                <input name="signed_at" type="date" />
              </label>
              <label>
                Effective from
                <input name="effective_from" type="date" required />
              </label>
              <label>
                Effective to
                <input name="effective_to" type="date" required />
              </label>
              {contracts && contracts.some((c) => c.status === "active") && (
                <label>
                  Supersedes
                  <select name="supersedes" defaultValue="">
                    <option value="">Nothing (starts after the current deal ends)</option>
                    {contracts
                      .filter((c) => c.status === "active")
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.team} {c.effective_from} → {c.effective_to}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>Incentive terms</legend>
          <label>
            Season
            <input name="season" inputMode="numeric" defaultValue={String(new Date().getUTCFullYear())} required />
          </label>
          <label>
            Category
            <select name="category" defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel(c).label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Measure
            <select name="measure" defaultValue="total">
              {MEASURES.map((m) => (
                <option key={m} value={m}>
                  {m.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Threshold (blank if undisclosed)
            <input name="threshold" inputMode="decimal" />
          </label>
          <label>
            Payout USD (blank if undisclosed)
            <input name="payout_usd" inputMode="decimal" />
          </label>
          <label>
            Tier
            <input name="tier" inputMode="numeric" defaultValue="1" />
          </label>
          <label className="ci-wide">
            Conditions, one per line (e.g. “team: Team makes the playoffs”)
            <textarea name="conditions" rows={2} />
          </label>
          <label className="ci-check">
            <input type="checkbox" name="team_dependent" /> Depends on team results
          </label>
          <label>
            Cap treatment
            <select name="cap_treatment" defaultValue="unknown">
              {CAP_TREATMENTS.map((c) => (
                <option key={c} value={c}>
                  {c === "ltbe" ? "LTBE" : c === "nltbe" ? "NLTBE" : "Unknown"}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        <fieldset>
          <legend>Source</legend>
          <SourceFields />
          <LinkFields />
        </fieldset>

        {errors.length > 0 && (
          <ul className="ci-note ci-note-error" role="alert">
            {errors.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <button type="submit" className="ci-primary" disabled={busy}>
          Record (starts unverified)
        </button>
      </form>
    </section>
  );
}

function SourceFields() {
  return (
    <>
      <label className="ci-wide">
        Source URL
        <input name="url" type="url" required placeholder="https://" />
      </label>
      <label>
        Publisher
        <input name="publisher" required maxLength={120} />
      </label>
      <label>
        Kind
        <select name="kind" defaultValue="">
          <option value="" disabled>
            Choose…
          </option>
          {SOURCE_KINDS.map((k) => (
            <option key={k} value={k}>
              {SOURCE_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Title (optional)
        <input name="title" maxLength={300} />
      </label>
      <label>
        Published (optional)
        <input name="published_at" type="date" />
      </label>
      <label>
        License basis
        <select name="license_basis" defaultValue="cite_and_link">
          <option value="cite_and_link">Cite and link</option>
          <option value="public_record">Public record</option>
        </select>
      </label>
      <label className="ci-wide">
        Notes (optional)
        <input name="notes" maxLength={1000} />
      </label>
    </>
  );
}

function LinkFields() {
  return (
    <>
      <label>
        This source
        <select name="stance" defaultValue="supports">
          <option value="supports">Supports these terms</option>
          <option value="contradicts">Contradicts these terms</option>
        </select>
      </label>
      <label className="ci-wide">
        Excerpt (the key line, up to 300 characters)
        <textarea name="excerpt" rows={2} maxLength={300} />
      </label>
    </>
  );
}
