import { burgundyOwnerResponse } from "@/lib/burgundy-owner-policy";
import { productionOwnerEnvironment } from "@/lib/production-owner-server";
import { serviceDb } from "@/lib/billing-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return burgundyOwnerResponse(
    req,
    productionOwnerEnvironment(),
    async (user, session) => {
      const result = await serviceDb()
        .rpc("age_session_live", {
          p_user: user,
          p_session: session,
        })
        .abortSignal(AbortSignal.timeout(3000));
      return !result.error && result.data === true;
    },
  );
}
