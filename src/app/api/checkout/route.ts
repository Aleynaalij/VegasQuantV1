import { randomUUID } from "node:crypto";
import { billingCatalog } from "@/lib/billing-catalog-server";
import { checkoutReservation, checkoutSessionForOrder, terminalExpiredCheckout } from "@/lib/checkout-session";
import {
  appOrigin,
  billingEnabled,
  billingMode,
  requestUser,
  sameOrigin,
  serviceDb,
  stripeClient,
  verifyRestrictedSandboxAccount,
} from "@/lib/billing-server";
export async function POST(req: Request) {
  if (!billingEnabled())
    return Response.json(
      { error: "Checkout is not configured yet." },
      { status: 503 },
    );
  if (!sameOrigin(req))
    return Response.json({ error: "Invalid origin." }, { status: 403 });
  const auth = await requestUser(req);
  if (!auth)
    return Response.json(
      { error: "Sign in with a confirmed email." },
      { status: 401 },
    );
  try {
    const age = await auth.db.rpc("age_verification_status");
    if (age.error)
      return Response.json(
        { error: "Age verification status is unavailable." },
        { status: 503 },
      );
    if (age.data.required && !age.data.verified)
      return Response.json(
        { error: "Verify your age before starting checkout." },
        { status: 403 },
      );
    const body = await req.json().catch(() => null);
    if (
      !body ||
      !["full", "monthly"].includes(body.plan) ||
      !Number.isSafeInteger(body.amount) ||
      body.amount <= 0
    )
      return Response.json(
        { error: "Reload Account to view current pricing." },
        { status: 400 },
      );
    const quote = (await billingCatalog()).find(
      (plan) => plan.plan === body.plan,
    );
    if (!quote || quote.amount !== body.amount)
      return Response.json(
        {
          error:
            "Pricing changed. Refresh Account and review the new price before continuing.",
        },
        { status: 409 },
      );
    const { data: access, error: accessError } = await auth.db.rpc("membership_status");
    if (accessError || typeof access?.allowed !== "boolean" || typeof access.admin_account !== "boolean")
      return Response.json(
        { error: "We couldn't verify your membership. Please retry before starting checkout." },
        { status: 503 },
      );
    if (access?.allowed || access?.admin_account)
      return Response.json(
        { error: "You already have access; no purchase is needed." },
        { status: 409 },
      );
    await verifyRestrictedSandboxAccount();
    const db = serviceDb();
    const { data: order, error } = await db.rpc("billing_order_v2", {
      p_expected_amount: quote.amount,
      p_id: randomUUID(),
      p_user: auth.user.id,
      p_plan: quote.plan,
      p_expires:
        quote.expires_at || new Date(Date.now() + 32 * 86400000).toISOString(),
    });
    if (error?.message === "Pricing changed")
      return Response.json(
        {
          error:
            "Pricing changed. Refresh Account and review the new price before continuing.",
        },
        { status: 409 },
      );
    if (error)
      return Response.json(
        {
          error:
            "An active pass or pending checkout may already exist. Retry your original plan or wait 31 minutes.",
        },
        { status: 409 },
      );
    if (!order || order.user_id !== auth.user.id)
      throw new Error("Order does not match the confirmed account.");
    const stripe = stripeClient();
    if (order.requires_checkout_reconciliation === true) {
      const prior = await terminalExpiredCheckout(stripe.checkout.sessions, order, {
        userId: auth.user.id, mode: billingMode(),
      });
      if (!prior)
        return Response.json(
          { error: "A previous checkout is unresolved. Check Account or contact support; no new purchase was started." },
          { status: 409 },
        );
      const released = await db.rpc("billing_checkout_release_expired_v2", {
        p_order: order.id, p_user: auth.user.id,
        p_expected_checkout: order.checkout_id, p_verified_checkout: prior,
      });
      if (released.error) throw released.error;
      return Response.json(
        { error: released.data === true
          ? "Your previous checkout expired. Refresh Account and confirm the current price to continue."
          : "The previous checkout changed. Refresh Account to verify your membership." },
        { status: 409 },
      ); // Never silently create another order/session after reconciliation.
    }
    if (order.requires_checkout_reconciliation !== undefined ||
        order.plan !== quote.plan || order.amount !== quote.amount)
      throw new Error("Order does not match the confirmed price.");
    if (!order.checkout_id && order.checkout_session_expires_at === null)
      return Response.json({ error: "A previous checkout is unresolved. Check Account or contact support; no new purchase was started." }, { status: 409 });
    if (!order.checkout_id) {
      const claim = await db.rpc("billing_checkout_claim_v2", {
        p_order: order.id, p_user: auth.user.id,
      });
      if (claim.error) throw claim.error;
      if (claim.data !== true)
        return Response.json({ error: "Checkout reservation changed. Refresh Account before retrying." }, { status: 409 });
    }
    const session = await checkoutSessionForOrder(stripe.checkout.sessions, order, {
      userId: auth.user.id, mode: billingMode(), recurring: quote.recurring,
    }, {
        mode: quote.recurring ? "subscription" : "payment",
        payment_method_types: ["card"],
        customer_email: auth.user.email,
        client_reference_id: auth.user.id,
        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: order.amount,
              ...(quote.recurring
                ? { recurring: { interval: "month" as const } }
                : {}),
              product_data: {
                name: quote.recurring
                  ? "Vegas Quant — Monthly Access"
                  : "Vegas Quant — Full 2026 Season",
                description: quote.recurring
                  ? "Renews monthly until canceled. Cancel in Account; access lasts through the paid period. Sports analysis only."
                  : "2026 season, playoffs and Super Bowl. One payment. No automatic renewal.",
              },
            },
            quantity: 1,
          },
        ],
        metadata: {
          order_id: order.id,
          user_id: auth.user.id,
          mode: billingMode(),
        },
        ...(quote.recurring
          ? {
              subscription_data: {
                metadata: { order_id: order.id, user_id: auth.user.id },
              },
            }
          : { payment_intent_data: { metadata: { order_id: order.id } } }),
        success_url: `${appOrigin()}/membership?payment=received`,
        cancel_url: `${appOrigin()}/membership?payment=cancelled`,
      });
    if (!session)
      return Response.json(
        { error: "This checkout is no longer available. Refresh Account to verify your membership before trying again." },
        { status: 409 },
      );
    if (!order.checkout_id) {
      const linked = await db.rpc("billing_checkout_link_v2", {
        p_order: order.id, p_user: auth.user.id, p_checkout: session.id,
      });
      if (linked.error) throw linked.error;
      if (linked.data !== true)
        return Response.json({ error: "Unable to verify the checkout reservation. Refresh Account before retrying." }, { status: 409 });
    }
    // Linking may itself have consumed the final reservation milliseconds.
    if (!checkoutReservation(order, Date.now()))
      return Response.json({ error: "Checkout expired. Refresh Account before trying again." }, { status: 409 });
    return Response.json(
      { url: session.url },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Checkout could not be started. Please try again." },
      { status: 502 },
    );
  }
}
