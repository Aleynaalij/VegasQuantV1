import type { Plan } from "./membership";

type OfferedPlan = {
  plan: Plan;
  amount: number;
  recurring: boolean;
  expires_at: string | null;
};

export type PlanOffers = {
  quotes: OfferedPlan[];
  enabled: boolean;
  mode: "live" | "test";
};

export function parsePlanOffers(value: unknown): PlanOffers {
  if (!value || typeof value !== "object") throw new Error("Missing pricing");
  const { quotes, enabled, mode } = value as Partial<PlanOffers>;
  if (
    !Array.isArray(quotes) ||
    quotes.length > 2 ||
    typeof enabled !== "boolean" ||
    (mode !== "live" && mode !== "test")
  )
    throw new Error("Invalid pricing");
  const seen = new Set<Plan>();
  for (const quote of quotes) {
    if (
      !quote ||
      (quote.plan !== "monthly" && quote.plan !== "full") ||
      seen.has(quote.plan) ||
      !Number.isSafeInteger(quote.amount) ||
      quote.amount <= 0 ||
      quote.recurring !== (quote.plan === "monthly") ||
      (quote.plan === "monthly"
        ? quote.expires_at !== null
        : typeof quote.expires_at !== "string" ||
          !Number.isFinite(Date.parse(quote.expires_at)))
    )
      throw new Error("Invalid plan");
    seen.add(quote.plan);
  }
  if (enabled && quotes.length === 0) throw new Error("No offers");
  return { quotes, enabled, mode };
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
export const formatPlanPrice = (cents: number) => usd.format(cents / 100);
