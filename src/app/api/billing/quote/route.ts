import { billingEnabled, billingMode } from "@/lib/billing-server";
import { billingCatalog } from "@/lib/billing-catalog-server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
export async function GET() {
  const enabled = billingEnabled(),
    mode = billingMode();
  if (!enabled)
    return Response.json({ quotes: [], enabled, mode }, { headers });
  try {
    return Response.json(
      { quotes: await billingCatalog(), enabled, mode },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Pricing unavailable" },
      { status: 503, headers },
    );
  }
}
