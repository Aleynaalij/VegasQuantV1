import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl, publishableKey } from "./supabase";
export function billingMode() {
  return process.env.STRIPE_MODE === "live" ? "live" : "test";
}
// Restricted keys are accepted only on the explicit, local disposable sandbox
// journey. Never change production live-key or test-event fulfillment gates.
export function restrictedSandboxEnabled() {
  if (process.env.STRIPE_MODE !== "test" ||
      process.env.VQ_STRIPE_SANDBOX_ACCEPTANCE !== "true" ||
      process.env.STRIPE_SANDBOX_ACCOUNT_ID !== "acct_1ULCigB6XHJ0LCNq") return false;
  try {
    const app = new URL(process.env.APP_URL || "");
    const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "");
    return app.protocol === "http:" && app.hostname === "127.0.0.1" &&
      db.protocol === "http:" && db.hostname === "127.0.0.1";
  } catch { return false; }
}
/** Verify the actual restricted key's account before any sandbox billing order write.
 * No production key path calls this read-only preflight. No response or key is logged.
 */
export async function verifyRestrictedSandboxAccount() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key?.startsWith("rk_test_")) return;
  if (!restrictedSandboxEnabled()) throw new Error("Restricted sandbox is not isolated");
  const r = await fetch("https://api.stripe.com/v1/account", {
    headers: { Authorization: `Bearer ${key}` },
    redirect: "error", cache: "no-store",
  });
  if (!r.ok || (await r.json())?.id !== "acct_1ULCigB6XHJ0LCNq")
    throw new Error("Restricted sandbox account mismatch");
}
export function billingEnabled() {
  const mode = billingMode();
  const key = process.env.STRIPE_SECRET_KEY;
  return Boolean(
    (key?.startsWith(mode === "test" ? "sk_test_" : "sk_live_") ||
      (key?.startsWith("rk_test_") && restrictedSandboxEnabled())) &&
      process.env.STRIPE_WEBHOOK_SECRET &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.BILLING_ENABLED === "true" &&
      (mode === "test" || process.env.STRIPE_LIVE_APPROVED === "true"),
  );
}
export function stripeClient() {
  if (!billingEnabled()) throw new Error("Checkout is not configured.");
  return new Stripe(process.env.STRIPE_SECRET_KEY!);
}
export function serviceDb() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("Billing database is not configured");
  return createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function requestUser(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  const db = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.auth.getUser(token);
  return error || !data.user?.email_confirmed_at
    ? null
    : { user: data.user, db };
}
export function appOrigin() {
  return new URL(process.env.APP_URL || "https://vegasquant.app").origin;
}
/**
 * Cross-site request guard: the browser's Origin must be our own site. Besides APP_URL, the host
 * the browser actually requested qualifies (www or another domain attached to this deployment). A
 * page on another site can't make its Origin match that host, and can't set forwarding headers
 * without a CORS preflight these routes never approve. (req.url can carry the server's internal
 * address, so the Host headers are used instead.)
 */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  if (origin === appOrigin()) return true;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return false;
  const proto =
    req.headers.get("x-forwarded-proto") ||
    new URL(req.url).protocol.replace(":", "");
  return origin === `${proto}://${host}`;
}
