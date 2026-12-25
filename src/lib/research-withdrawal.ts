/** Status comes from the exact published leg, not player text or recent form. */
export type WithdrawalRow = {
  leg_key: string;
  kind: string;
  research_withdrawn_at: string | null;
  research_withdrawal_reason: string | null;
};
export type WithdrawalStatus =
  | { state: "active" }
  | { state: "withdrawn"; reason: string }
  | { state: "unavailable" };

/** Missing, duplicate, or incomplete rows must not unlock research actions. */
export function researchWithdrawalStatus(
  rows: readonly WithdrawalRow[] | null,
  key: string,
): WithdrawalStatus {
  const matches = rows?.filter((row) => row.leg_key === key) ?? [];
  if (matches.length !== 1 || matches[0].kind !== "RESEARCH")
    return { state: "unavailable" };
  const row = matches[0];
  if (
    typeof row.research_withdrawn_at === "string" &&
    row.research_withdrawn_at
  )
    return {
      state: "withdrawn",
      reason: row.research_withdrawal_reason || "Pregame review",
    };
  return row.research_withdrawn_at === null &&
    row.research_withdrawal_reason === null
    ? { state: "active" }
    : { state: "unavailable" };
}
