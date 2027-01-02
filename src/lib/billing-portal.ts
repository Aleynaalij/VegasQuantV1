import type Stripe from "stripe";

const TAG = "membership-v1";
type Mode = "test" | "live";
type Configs = Pick<Stripe["billingPortal"]["configurations"], "list" | "create">;
type Portal = Pick<Stripe["billingPortal"]["sessions"], "create">;

function providerId(v: unknown, prefix: string): v is string {
  return typeof v === "string" && v.startsWith(prefix) && /^[a-zA-Z0-9_]+$/.test(v) && v.length > prefix.length;
}

export function portalReturnUrl(origin: string, mode: Mode) {
  const u = new URL(origin);
  if (u.origin !== origin || u.username || u.password ||
      (u.protocol !== "https:" && !(mode === "test" && u.protocol === "http:" && u.hostname === "127.0.0.1")))
    throw Error("Unsafe billing return origin");
  return u.origin + "/membership";
}

/** Stripe returns effective feature flags; metadata alone is not a safety guard. */
export function assertSafeMembershipPortal(config: Stripe.BillingPortal.Configuration, mode: Mode) {
  if (!config || !providerId(config.id, "bpc_") || config.object !== "billing_portal.configuration" ||
      config.active !== true || config.livemode !== (mode === "live") ||
      config.metadata?.vegas_quant !== TAG ||
      config.features?.subscription_cancel?.enabled !== true ||
      config.features.subscription_cancel.mode !== "at_period_end" ||
      config.features.subscription_cancel.proration_behavior !== "none" ||
      config.features?.subscription_update?.enabled !== false)
    throw Error("Unsafe membership portal configuration");
  return config;
}

/** Full bounded list, not just first tagged result. Incomplete/ambiguous reads do
 * not authorize creation. Never change an existing provider configuration.
 */
export async function findMembershipPortal(configs: Pick<Configs,"list">, mode: Mode) {
  let cursor: string | undefined;
  let match: Stripe.BillingPortal.Configuration | null = null;
  const seen = new Set<string>();
  for (let pageNo=0; pageNo<5; pageNo++) {
    const page = await configs.list({active:true,limit:100,...(cursor ? {starting_after:cursor} : {})});
    if (!Array.isArray(page?.data) || typeof page.has_more !== "boolean") throw Error("Incomplete portal configuration list");
    for (const c of page.data) {
      if (!providerId(c?.id, "bpc_") || seen.has(c.id)) throw Error("Malformed portal configuration list");
      seen.add(c.id);
      if (c.metadata?.vegas_quant !== TAG) continue;
      if (match) throw Error("Ambiguous membership portal configuration");
      match = assertSafeMembershipPortal(c,mode);
    }
    if (!page.has_more) return match;
    cursor=page.data.at(-1)?.id;
    if (!cursor) throw Error("Malformed portal pagination");
  }
  throw Error("Incomplete portal configuration list");
}
export async function membershipPortalSession(
  configs: Configs, sessions: Portal, customer: string, origin: string, mode: Mode,
) {
  if (!providerId(customer,"cus_")) throw Error("Invalid billing account");
  const returnUrl=portalReturnUrl(origin,mode);
  let config=await findMembershipPortal(configs,mode);
  if (!config) {
    config=assertSafeMembershipPortal(await configs.create({
      business_profile: {headline:"Manage your Vegas Quant membership"},
      default_return_url:returnUrl,
      features:{
        payment_method_update:{enabled:true},
        invoice_history:{enabled:true},
        customer_update:{enabled:false},
        subscription_cancel:{enabled:true,mode:"at_period_end",proration_behavior:"none"},
        subscription_update:{enabled:false,default_allowed_updates:[],proration_behavior:"none"},
      },
      login_page:{enabled:false},
      metadata:{vegas_quant:TAG},
    },{idempotencyKey:"vq-portal-membership-safe-v2"}),mode);
    // Re-enumerate after creation to catch a concurrent tagged provider config.
    const persisted=await findMembershipPortal(configs,mode);
    if (!persisted || persisted.id!==config.id) throw Error("Portal configuration creation not uniquely confirmed");
    config=persisted;
  }
  const portal=await sessions.create({configuration:config.id,customer,return_url:returnUrl});
  if (!portal || !providerId(portal.id,"bps_") || portal.object!=="billing_portal.session" ||
      portal.livemode !== (mode==="live") || portal.customer!==customer ||
      portal.configuration!==config.id || portal.return_url!==returnUrl ||
      typeof portal.url!=="string")
    throw Error("Portal session does not match account");
  const u=new URL(portal.url);
  if (u.origin!=="https://billing.stripe.com" || u.username || u.password)
    throw Error("Unsafe Stripe portal URL");
  return portal.url;
}
