import { randomUUID } from "node:crypto";
import { billingCatalog } from "@/lib/billing-catalog-server";
import {
  appOrigin,
  billingEnabled,
  billingMode,
  requestUser,
  sameOrigin,
  serviceDb,
  stripeClient,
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
    if (!order || order.plan !== quote.plan || order.amount !== quote.amount)
      throw new Error("Order does not match the confirmed price.");
    const stripe = stripeClient();
    const session = await stripe.checkout.sessions.create(
      {
        mode: quote.recurring ? "subscription" : "payment",
        payment_method_types: ["card"],
        customer_email: auth.user.email,
        client_reference_id: auth.user.id,
        expires_at:
          Math.floor(new Date(order.created_at).getTime() / 1000) + 1800,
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
      },
      { idempotencyKey: `vq-order-${order.id}` },
    );
    const linked = await db.rpc("billing_link", {
      p_order: order.id,
      p_checkout: session.id,
    });
    if (linked.error) throw linked.error;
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
