import { serviceDb } from "./billing-server";
import { parsePlanOffers } from "./plan-offers";

export async function billingCatalog() {
  const { data, error } = await serviceDb().rpc("billing_catalog_v2");
  if (error) throw new Error("Billing prices could not be loaded.");
  return parsePlanOffers({ quotes: data, enabled: true, mode: "live" }).quotes;
}
