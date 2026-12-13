import { requestUser } from "@/lib/billing-server";
import { reports } from "@/lib/nfl-report-batch";

export const dynamic = "force-dynamic";
const reply = (status: number, rows: ReturnType<typeof reports> = []) =>
  Response.json(rows, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Authorization" },
  });
export async function GET(req: Request) {
  try {
    const auth = await requestUser(req);
    if (!auth) return reply(401);
    const [membership, age] = await Promise.all([
      auth.db.rpc("membership_status"),
      auth.db.rpc("age_verification_status"),
    ]);
    if (
      membership.error ||
      age.error ||
      typeof age.data?.required !== "boolean" ||
      typeof age.data?.verified !== "boolean"
    )
      return reply(503);
    if (
      membership.data?.allowed !== true ||
      (age.data.required && !age.data.verified)
    )
      return reply(403);
    return reply(200, reports(Date.now()));
  } catch {
    return reply(503);
  }
}
