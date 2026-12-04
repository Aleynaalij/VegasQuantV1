import { requestUser } from "@/lib/billing-server";

/** Server check for the replay routes: a signed-in member (membership_status.allowed) or admin. */
export async function replayAccess(req: Request): Promise<{ ok: true } | { ok: false; status: 401 | 403; error: string }> {
  const auth = await requestUser(req);
  if (!auth) return { ok: false, status: 401, error: "Sign in required." };
  const m = await auth.db.rpc("membership_status");
  const a = m.data as { allowed?: boolean; admin?: boolean } | null;
  if (m.error || !(a?.allowed === true || a?.admin === true))
    return { ok: false, status: 403, error: "Game replays are for members." };
  return { ok: true };
}

export const replayHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
} as const;
