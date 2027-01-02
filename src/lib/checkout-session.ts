import type Stripe from "stripe";

export const CHECKOUT_HOLD_SECONDS = 31 * 60;
const LEGACY_CHECKOUT_SECONDS = 30 * 60;

export type CheckoutOrder = {
  id: string;
  user_id: string;
  plan: string;
  amount: number;
  created_at: string;
  checkout_id: string | null;
  checkout_session_expires_at: number | null;
};
type Options = {
  userId: string;
  mode: "test" | "live";
  recurring: boolean;
  now?: () => number;
};
type Sessions = Pick<Stripe["checkout"]["sessions"], "create" | "retrieve">;
type ReconcileSessions = Pick<Stripe["checkout"]["sessions"], "list" | "retrieve">;

/**
 * Stripe requires at least 30 minutes from its session creation time, not ours.
 * New v2 orders persist their deterministic expiry within the existing 31-minute
 * DB reservation. Existing legacy orders preserve their original idempotent
 * request parameters; don't extend them or create another provider session.
 */
function reservationWindow(order: CheckoutOrder) {
  const created = typeof order.created_at === "string" ? Date.parse(order.created_at) : NaN;
  if (!Number.isFinite(created))
    throw Error("Invalid checkout reservation");
  const startSecond = Math.floor(created / 1000);
  const maxExpiry = startSecond + CHECKOUT_HOLD_SECONDS;
  const expiry = order.checkout_session_expires_at === null
    ? startSecond + LEGACY_CHECKOUT_SECONDS
    : order.checkout_session_expires_at;
  if (!Number.isSafeInteger(expiry) ||
      (order.checkout_session_expires_at !== null && expiry !== maxExpiry))
    throw Error("Invalid checkout expiry");
  const holdUntil = created + CHECKOUT_HOLD_SECONDS * 1000;
  return { expiry, holdUntil, startSecond };
}
export function checkoutReservation(order: CheckoutOrder, now: number) {
  const window=reservationWindow(order);
  if (!Number.isFinite(now)) throw Error("Invalid checkout clock");
  if (now >= window.holdUntil || now >= window.expiry * 1000) return null;
  return window;
}
function sessionId(value: unknown, mode: Options["mode"]): value is string {
  return typeof value==="string" && value.startsWith("cs_"+mode+"_") &&
    /^cs_(test|live)_[a-zA-Z0-9_]+$/.test(value);
}
function assertOrderBinding(order: CheckoutOrder, userId:string, mode:Options["mode"]) {
  if (typeof order.id !== "string" || !order.id || order.user_id !== userId ||
      !Number.isSafeInteger(order.amount) || order.amount <= 0 ||
      !["monthly","full","half"].includes(order.plan) ||
      (order.checkout_id !== null && !sessionId(order.checkout_id,mode)))
    throw Error("Invalid checkout order");
}
function assertSessionBinding(
 session:Stripe.Checkout.Session, order:CheckoutOrder, userId:string, mode:Options["mode"], expiry:number,
) {
  if (!session || !sessionId(session.id,mode) ||
      (order.checkout_id && session.id !== order.checkout_id) ||
      session.livemode !== (mode === "live") ||
      session.client_reference_id !== userId ||
      session.metadata?.order_id !== order.id ||
      session.metadata?.user_id !== userId ||
      session.metadata?.mode !== mode ||
      session.mode !== (order.plan==="monthly" ? "subscription" : "payment") ||
      session.currency !== "usd" ||
      session.amount_total !== order.amount ||
      session.expires_at !== expiry)
    throw Error("Checkout session does not match the reserved order");
}

export async function checkoutSessionForOrder(
  sessions: Sessions,
  order: CheckoutOrder,
  options: Options,
  params: Omit<Stripe.Checkout.SessionCreateParams, "expires_at">,
) {
  const now = options.now ?? Date.now;
  assertOrderBinding(order,options.userId,options.mode);
  if(order.plan !== (options.recurring?"monthly":"full"))throw Error("Invalid checkout order");
  const reservation = checkoutReservation(order, now());
  if (!reservation) return null;
  // Legacy unlinked parameters (email, origin, copy) cannot be proven identical.
  // Do not issue another create. A linked legacy session remains retrievable.
  if (!order.checkout_id && order.checkout_session_expires_at === null) return null;

  // A successful create followed by a lost link/write can be retried with precisely
  // the original key and parameters. The provider may reject a first create that
  // arrived too late for its 30-minute minimum. Never retry with a later expiry
  // or a new key. A linked session is retrieved rather than recreated.
  const session = order.checkout_id
    ? await sessions.retrieve(order.checkout_id)
    : await sessions.create(
        { ...params, expires_at: reservation.expiry },
        { idempotencyKey: `vq-order-${order.id}` },
      );

  assertSessionBinding(session,order,options.userId,options.mode,reservation.expiry);

  // In particular, a completed payment awaiting its webhook must not be sent
  // back to Checkout while this reservation is pending.
  if (session.status !== "open" || session.payment_status !== "unpaid" ||
      !checkoutReservation(order, now())) return null;
  if (!session.url || new URL(session.url).origin !== "https://checkout.stripe.com")
    throw Error("Invalid checkout URL");
  return session;
}

/** A stale reservation is not evidence that a Stripe payment failed. Retrieve
 * the linked session or recover a positive exact receipt from the bounded
 * creation interval. Empty/partial lists do not authorize release; provider
 * errors propagate. Never create, cancel, or expire a provider session here.
 */
export async function terminalExpiredCheckout(
  sessions: ReconcileSessions,
  order: CheckoutOrder,
  options: Pick<Options,"userId"|"mode"|"now">,
): Promise<string | null> {
  assertOrderBinding(order,options.userId,options.mode);
  const window=reservationWindow(order);
  const now=(options.now??Date.now)();
  if(!Number.isFinite(now)||now<window.holdUntil)return null;
  let id=order.checkout_id;
  if(!id){
    // Legacy unlinked history or a durable v2 claim whose response was lost.
    // Exact metadata is required, unrelated sessions are not logged or stored.
    // A complete, bounded read with no positive receipt remains unresolved.
    let cursor:string|undefined,match:string|null=null,exhausted=false;
    const seen=new Set<string>();
    for(let pageNo=0;pageNo<5;pageNo++){
      const page=await sessions.list({
        limit:100,
        created:{gte:window.startSecond-60,lte:window.expiry},
        ...(cursor?{starting_after:cursor}:{}),
      });
      if(!Array.isArray(page?.data)||typeof page.has_more!=="boolean")throw Error("Malformed Checkout listing");
      for(const item of page.data){
        if(!sessionId(item?.id,options.mode)||seen.has(item.id) ||
          !Number.isSafeInteger(item.created) || item.created<window.startSecond-60 || item.created>window.expiry)
          throw Error("Malformed Checkout listing");
        seen.add(item.id);
        if(item.metadata?.order_id!==order.id)continue;
        assertSessionBinding(item,order,options.userId,options.mode,window.expiry);
        if(match!==null) return null; // ambiguous provider history
        match=item.id;
      }
      if(!page.has_more){exhausted=true;break;}
      cursor=page.data.at(-1)?.id;
      if(!cursor)throw Error("Malformed Checkout pagination");
    }
    if(!exhausted||!match)return null;
    id=match;
  }
  const session=await sessions.retrieve(id);
  if(session?.id!==id)throw Error("Checkout retrieval identity mismatch");
  assertSessionBinding(session,order,options.userId,options.mode,window.expiry);
  if(!Number.isSafeInteger(session.created)||session.created<window.startSecond-60||
    session.created>window.expiry||session.status!=="expired"||session.payment_status!=="unpaid"||
    session.subscription!==null||session.payment_intent!==null||session.setup_intent!==null||
    session.invoice!==null||session.after_expiration!==null||session.recovered_from!==null) return null;
  return id;
}
