"use client";
import { useState } from "react";
import {
  CONTRACT_DISCLAIMER,
  RADAR_FLAG_RULES,
  RADAR_RULES,
  categoryLabel,
  isVerified,
  type RadarEntry,
} from "@/lib/contract-intelligence";

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const num = (n: number | null, unit = "") => (n == null ? "—" : `${n.toLocaleString("en-US")}${unit}`);

export const CLASS_LABEL: Record<RadarEntry["cls"], string> = {
  within_single_game_range: "Within single-game range",
  multiple_games_required: "Multiple games required",
  eligibility_dependent: "Eligibility dependent",
  incentive_achieved: "Incentive achieved",
  verification_pending: "Verification pending",
  no_longer_attainable: "No longer attainable",
};
export const FLAG_LABEL: Record<RadarEntry["flags"][number], string> = {
  milestone_approaching: "Milestone approaching",
  multiple_incentives_active: "Multiple incentives active",
  team_dependent: "Team result required",
  beyond_season_best: "Beyond season best",
  stale_verification: "Re-verify sources",
};
const VERIFICATION_LABEL = {
  primary_verified: "Verified · primary source",
  corroborated: "Verified · two independent sources",
  single_source: "Unverified · one source",
  unverified: "Unverified · no source",
  contradicted: "Contradicted · in review",
} as const;

/** One incentive: the facts and arithmetic up front, the full analysis behind a disclosure. */
export default function IncentiveCard({ entry, matchup }: { entry: RadarEntry; matchup?: string }) {
  const [open, setOpen] = useState(false);
  const { incentive: inc, analysis: a, cls, flags } = entry;
  const cat = categoryLabel(inc.category);
  const verified = isVerified(inc.verification);
  const pct = a.calculations.percentComplete;
  const id = `ci-${inc.id}`;
  return (
    <article className={`ci-card ci-${cls}`} aria-labelledby={`${id}-title`}>
      <header className="ci-head">
        <span className="ci-eyebrow">
          {inc.league.toUpperCase()} · {inc.team} · {inc.season}
        </span>
        <span className={`ci-status ${verified ? "ok" : "pending"}`}>{CLASS_LABEL[cls]}</span>
      </header>
      <h3 id={`${id}-title`}>{inc.player}</h3>
      <p className={`ci-verify ${verified ? "ok" : "pending"}`}>{VERIFICATION_LABEL[inc.verification]}</p>

      <div className="ci-money">
        <div>
          <small>Potential bonus</small>
          <b className={a.facts.payoutUsd == null ? "ci-undisclosed" : undefined}>
            {a.facts.payoutUsd == null ? "Undisclosed" : usd(a.facts.payoutUsd)}
          </b>
        </div>
        <div>
          <small>Games remaining</small>
          <b>{a.facts.gamesRemaining}</b>
        </div>
      </div>

      <div className="ci-progress">
        <div className="ci-progress-row">
          <b>{cat.label}</b>
          <span>
            {num(a.facts.current)} / {a.facts.threshold == null ? "undisclosed" : num(a.facts.threshold)}
          </span>
        </div>
        <div
          className="ci-bar"
          role="progressbar"
          aria-label={`${cat.label} progress toward the incentive`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
          aria-valuetext={pct == null ? "Threshold undisclosed" : `${pct}% complete`}
        >
          <i style={{ width: `${pct ?? 0}%` }} />
        </div>
        <div className="ci-progress-row ci-muted">
          <span>Milestone progress</span>
          <span>{pct == null ? "—" : `${pct}%`}</span>
        </div>
      </div>

      <dl className="ci-rows">
        <div>
          <dt>Remaining</dt>
          <dd>{num(a.calculations.remaining, cat.unit && inc.measure === "total" ? ` ${cat.unit}` : "")}</dd>
        </div>
        <div>
          <dt>Needed per game</dt>
          <dd>{num(a.calculations.requiredPerGame)}</dd>
        </div>
        <div>
          <dt>Season average · last 5</dt>
          <dd>
            {num(a.context.seasonAverage)} · {num(a.context.lastFiveAverage)}
          </dd>
        </div>
        {matchup && (
          <div>
            <dt>Next game</dt>
            <dd>{matchup}</dd>
          </div>
        )}
        {a.context.propLine != null && (
          <div>
            <dt>Prop line</dt>
            <dd>{a.context.propLine}</dd>
          </div>
        )}
      </dl>

      {flags.length > 0 && (
        <ul className="ci-flags" aria-label="Flags">
          {flags.map((f) => (
            <li key={f} title={RADAR_FLAG_RULES[f]}>
              {FLAG_LABEL[f]}
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="ci-more" aria-expanded={open} aria-controls={`${id}-full`} onClick={() => setOpen(!open)}>
        {open ? "Hide full analysis" : "Full analysis"}
      </button>
      {open && (
        <div id={`${id}-full`} className="ci-full">
          <section>
            <h4>Verified facts</h4>
            <ul>
              <li>
                Threshold: {a.facts.threshold == null ? "undisclosed" : `${num(a.facts.threshold)} ${cat.unit}`} · payout:{" "}
                {a.facts.payoutUsd == null ? "undisclosed" : usd(a.facts.payoutUsd)}
              </li>
              <li>
                Season so far: {num(a.facts.current)} in {a.facts.gamesPlayed} games
              </li>
              {inc.conditions.map((c) => (
                <li key={c.text}>Condition: {c.text}</li>
              ))}
            </ul>
          </section>
          <section>
            <h4>Calculations</h4>
            <ul>
              <li>
                {pct == null ? "Progress cannot be calculated without a disclosed threshold." : `${pct}% complete; ${num(a.calculations.remaining)} to go; ${num(a.calculations.requiredPerGame)} a game.`}
              </li>
              {a.calculations.assumptions.map((s) => (
                <li key={s}>Assumes: {s}</li>
              ))}
              <li>
                Classified “{CLASS_LABEL[cls]}”: {RADAR_RULES[cls]}
              </li>
            </ul>
          </section>
          <section>
            <h4>Statistical projection</h4>
            <ul>
              <li>Projected finish at his season pace: {num(a.projections.projectedFinish)}</li>
              {a.projections.resampledShare != null && (
                <li>
                  {Math.round(a.projections.resampledShare * 100)}% of 10,000 resampled finishes reach it (his own games this
                  season, drawn at random).
                </li>
              )}
              <li className="ci-muted">{a.projections.method}</li>
            </ul>
          </section>
          <section>
            <h4>Context</h4>
            <ul>
              <li>Best game this season: {num(a.context.bestGame)}</li>
              {a.context.gamesAtOrAboveRequired != null && (
                <li>
                  {a.context.gamesAtOrAboveRequired} of {a.facts.gamesPlayed} games at or above the {num(a.calculations.requiredPerGame)} needed
                </li>
              )}
              {a.context.propLineNote && <li>{a.context.propLineNote}</li>}
            </ul>
          </section>
          <section>
            <h4>Sources</h4>
            <ul>
              {inc.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noreferrer noopener">
                    {s.publisher}
                  </a>{" "}
                  <span className="ci-muted">
                    · {s.kind.replace(/_/g, " ")}
                    {s.publishedAt ? ` · ${s.publishedAt.slice(0, 10)}` : ""}
                    {s.stance === "contradicts" ? " · contradicts" : ""}
                  </span>
                </li>
              ))}
              <li className="ci-muted">
                Last verified: {inc.lastVerifiedAt ? inc.lastVerifiedAt.slice(0, 10) : "never"}
              </li>
            </ul>
          </section>
          <p className="ci-disclaimer">{CONTRACT_DISCLAIMER}</p>
        </div>
      )}
    </article>
  );
}
