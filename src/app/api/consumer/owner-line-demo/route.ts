import { productionOwnerEnvironment } from "@/lib/production-owner-server";
import { ownerLineDemoResponse } from "@/lib/owner-line-demo-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(req: Request) {
  return ownerLineDemoResponse(req, productionOwnerEnvironment());
}
