"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Shell } from "@/components/ui";
import { useIsAdmin } from "@/lib/use-admin";
import { CONTRACT_DISCLAIMER, RADAR_FLAG_RULES, RADAR_RULES, buildRadar, type RadarClass } from "@/lib/contract-intelligence";
import { SYNTHETIC_AS_OF, SYNTHETIC_ROWS } from "@/lib/contract-synthetic";
import IncentiveCard, { CLASS_LABEL, FLAG_LABEL } from "./incentive-card";
import "@/app/contract-intelligence.css";

/**
 * Contract Intelligence Radar, admin preview. Runs on SYNTHETIC data until the registry migration is
 * approved and holds verified records; members see nothing here yet.
 */
export default function ContractRadar() {
  const admin = useIsAdmin();
  const [league, setLeague] = useState<"all" | "nfl" | "nba">("all");
  const [audience, setAudience] = useState<"admin" | "member">("admin");
  const radar = useMemo(() => buildRadar(SYNTHETIC_ROWS, new Date(SYNTHETIC_AS_OF), audience), [audience]);
  const shown = radar.filter((e) => league === "all" || e.incentive.league === league);
  const counts = shown.reduce<Partial<Record<RadarClass, number>>>((m, e) => ((m[e.cls] = (m[e.cls] ?? 0) + 1), m), {});
  const matchup = new Map(SYNTHETIC_ROWS.map((r) => [r.incentive.id, r.matchup]));

  return (
    <Shell active="intelligence">
      {admin !== true ? (
        <section className="ci-gate">
          <h1>{admin === null ? "Checking admin access…" : "Verified admin access required"}</h1>
          {admin === false && (
            <p>
              Contract Intelligence is in private preview. <Link href="/membership">Sign in with your admin account</Link>.
            </p>
          )}
        </section>
      ) : (
        <div className="ci-page">
          <header className="ci-page-head">
            <span className="ci-eyebrow">VEGAS QUANT · CONTRACT INTELLIGENCE</span>
            <h1>Contract Intelligence Radar</h1>
            <p className="ci-synthetic" role="note">
              <b>Synthetic demonstration.</b> Invented players, contracts and sources. No real contract data is loaded until
              sourcing is licensed and the registry is approved.
            </p>
            <p className="ci-muted">
              <Link href="/admin/contract-intelligence/registry">Open the incentive registry</Link> to record sourced
              incentives and work the review queue.
            </p>
          </header>

          <div className="ci-controls">
            <div className="ci-seg" role="group" aria-label="League">
              {(["all", "nfl", "nba"] as const).map((l) => (
                <button key={l} type="button" aria-pressed={league === l} onClick={() => setLeague(l)}>
                  {l === "all" ? "All" : l.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="ci-seg" role="group" aria-label="View as">
              {(["admin", "member"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={audience === v} onClick={() => setAudience(v)}>
                  {v === "admin" ? "Admin view" : "Member view"}
                </button>
              ))}
            </div>
          </div>

          <ul className="ci-summary" aria-label="Radar summary">
            {(Object.keys(RADAR_RULES) as RadarClass[]).map((c) => (
              <li key={c} title={RADAR_RULES[c]}>
                <b>{counts[c] ?? 0}</b>
                <span>{CLASS_LABEL[c]}</span>
              </li>
            ))}
          </ul>

          <div className="ci-grid">
            {shown.map((e) => (
              <IncentiveCard key={e.incentive.id} entry={e} matchup={matchup.get(e.incentive.id)} />
            ))}
          </div>

          <details className="ci-rules">
            <summary>How the radar classifies</summary>
            <dl>
              {(Object.keys(RADAR_RULES) as RadarClass[]).map((c) => (
                <div key={c}>
                  <dt>{CLASS_LABEL[c]}</dt>
                  <dd>{RADAR_RULES[c]}</dd>
                </div>
              ))}
              {(Object.keys(RADAR_FLAG_RULES) as (keyof typeof RADAR_FLAG_RULES)[]).map((f) => (
                <div key={f}>
                  <dt>{FLAG_LABEL[f]}</dt>
                  <dd>{RADAR_FLAG_RULES[f]}</dd>
                </div>
              ))}
            </dl>
          </details>
          <p className="ci-disclaimer">{CONTRACT_DISCLAIMER}</p>
        </div>
      )}
    </Shell>
  );
}
