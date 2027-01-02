// Auth and core-flow regression checklist (C3). Synthetic data and fake tokens only; nothing reaches a
// real auth server. Needs the app on :3100 built with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
// and scripts/ui-smoke/stub.mjs running (see check.mjs).
// Cases: signed out, slow access check, membership denied, signed in, expired session that refreshes,
// expired session whose refresh is refused, access check failing then retried, and a dropped request.
// Member-only research must never show unless access was granted.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
// Negative controls for reviewers (UI_SMOKE_NEGATIVE): "nav-tab" hides The Zone tab in both navs;
// "retry" makes every Retry button do nothing. A correct run of this script must then FAIL.
const NEGATIVE = process.env.UI_SMOKE_NEGATIVE || "";
const sabotage = (ctx) => NEGATIVE && ctx.addInitScript((mode) => {
  // Hidden with CSS rather than removed, so React hydration is untouched.
  if (mode === "nav-tab") document.addEventListener("DOMContentLoaded", () => {
    const s = document.createElement("style");
    s.textContent = '.mobile-nav a[href="/community"], .sidebar a[href="/community"] { display: none !important; }';
    document.head.append(s);
  });
  if (mode === "retry") window.addEventListener("click", (e) => {
    const b = e.target.closest?.("button");
    if (b && /retry/i.test(b.innerText)) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}, NEGATIVE);

const MEMBER_POST = "Sample Seahawks–Broncos injury update"; // stub research_feed_posts row (members only)
// Exercise the retained publication feed through a legacy release fragment.
// Plain latest now opens the event lounge; its redirect is asserted separately below.
const FEED = "/feed?view=latest#release-auth-fixture";
const ACCESS_NOTE = "Sign in or manage research access";
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
  // An established member: the first-visit welcome (src/components/welcome.tsx VERSION) was already seen.
  email: "smoke@example.com", app_metadata: {}, user_metadata: { vq_welcome_version: 1 }, created_at: "2026-10-01T00:00:00Z" };
const allowed = { allowed: true, admin: false, member_code: "SAMPLE" };
const denied = { allowed: false, admin: false, member_code: null };

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
const failures = [];
const results = [];

// One isolated browser context per case. `expiresIn` sets the stored session's expiry in seconds
// (negative = already expired); null = signed out.
async function scenario(name, { expiresIn = 86400 * 400, setup, width=390 } = {}, body) {
  const ctx = await browser.newContext({ viewport: { width, height: width===390?844:900 }, reducedMotion: "reduce" });
  await sabotage(ctx);
  if (expiresIn !== null)
    await ctx.addInitScript(([u, e]) => localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "smoke", refresh_token: "smoke-refresh", token_type: "bearer", expires_in: 3600,
      // Relative to the pinned clock below, not the real one.
      expires_at: Math.floor(Date.parse("2026-10-14T02:00:00Z") / 1000) + e, user: u })), [user, expiresIn]);
  // This member already confirmed the one-time app reinstall notice, so it does not cover the page.
  // They also chose "Not now" on the alerts prompt (src/components/notification-bootstrap.tsx).
  await ctx.addInitScript((id) => {
    localStorage.setItem(`vq-app-refresh:${id}`, "gold-2026-10-22-v2");
    localStorage.setItem(`vq-push-prompt:${id}`, String(Date.parse("2026-10-21T00:00:00Z")));
  }, user.id);
  await ctx.route("**/rest/v1/rpc/notification_inbox", (r) => r.fulfill({ json: { items: [], snapshot_at: new Date().toISOString() } }));
  const state = {};
  if (setup) await setup(ctx, state);
  const page = await ctx.newPage();
  // Pin "now" to the stub's synthetic date (as check.mjs does) while timers keep running normally.
  await page.clock.setFixedTime(new Date("2026-10-14T02:00:00Z"));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const before = failures.length;
  const fail = (msg) => failures.push(`${name}: ${msg}`);
  const go = async (path) => {
    const res = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 }).catch((e) => (errors.push(String(e)), null));
    await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())).catch(() => {});
    if ((res?.status() ?? 0) >= 500) fail(`${path} HTTP ${res?.status()}`);
  };
  // Long lists use content-visibility: auto, which hides off-screen cards from innerText: render all first.
  const text = () => page.evaluate(() => {
    if (!document.getElementById("smoke-cv")) {
      const s = document.createElement("style");
      s.id = "smoke-cv";
      s.textContent = "* { content-visibility: visible !important; }";
      document.head.append(s);
    }
    return document.body.innerText;
  });
  const has = async (t) => (await text()).toLowerCase().includes(t.toLowerCase());
  try {
    await body({ page, go, has, text, fail, state });
  } catch (e) {
    fail(`threw · ${String(e).slice(0, 200)}`);
  }
  if (errors.length) fail(`page error · ${errors[0].slice(0, 160)}`);
  if (await has("The desk hit a snag").catch(() => false)) fail("shows the full-page error");
  results.push(`${failures.length > before ? "FAIL" : "ok  "} ${name}`);
  console.log(results.at(-1));
  await ctx.close();
}
const membership = (ctx, json, opts = {}) =>
  ctx.route("**/rest/v1/rpc/membership_status", async (r) => {
    if (opts.delay) await new Promise((res) => setTimeout(res, opts.delay));
    return r.fulfill(typeof json === "function" ? json() : { json });
  });

await scenario("signed out", { expiresIn: null, setup: (ctx) => membership(ctx, denied) }, async ({ go, has, fail }) => {
  await go("/membership");
  if (!(await has("Join the desk."))) fail("/membership does not offer joining");
  if (!(await has("Sign in"))) fail("/membership has no sign-in form");
  await go(FEED);
  if (!(await has(ACCESS_NOTE))) fail("feed has no sign-in note");
  if (await has(MEMBER_POST)) fail("feed shows member research to a signed-out visitor");
  await go("/notifications");
  if (!(await has("to see your notifications"))) fail("/notifications has no sign-in prompt");
});

await scenario("signup starts free and retry shows only current quote prices", {
  expiresIn: null,
  setup: async (ctx, state) => {
    await membership(ctx, denied);
    await ctx.route("**/api/billing/quote", (r) => {
      state.quoteReads = (state.quoteReads || 0) + 1;
      if (state.quoteReads === 1) return r.fulfill({ status: 503, json: { error: "Synthetic failure" } });
      return r.fulfill({ json: {
        enabled: true, mode: "live",
        quotes: [{ plan: "monthly", amount: 799, recurring: true, expires_at: null }],
      } });
    });
    await ctx.route("**/auth/v1/signup**", (r) => {
      state.registrations = (state.registrations || 0) + 1;
      state.consent = r.request().postDataJSON().data?.vq_age_21_self_attested;
      return r.fulfill({ json: { ...user, email: "new-signup@example.invalid", identities: [{ id: "signup-smoke" }] } });
    });
    await ctx.route("**/api/checkout", (r) => {
      state.checkoutCalls = (state.checkoutCalls || 0) + 1;
      return r.fulfill({ status: 500, json: { error: "Signup must not start checkout" } });
    });
  },
}, async ({ go, page, has, fail, state }) => {
  await go("/membership?signup=1");
  await page.getByRole("heading", { name: "Create your free account" }).waitFor();
  if (!(await has("No card required")) || !(await has("never converts to a paid plan automatically"))) fail("missing free signup terms");
  if (!(await has("Current prices couldn’t be loaded"))) fail("cannot tell that pricing failed");
  if (await has("$5") || await has("$20")) fail("invented prices while the quote was unavailable");
  await page.getByRole("button", { name: "Retry prices" }).click();
  const prices = page.getByRole("region", { name: "Current Premium prices" });
  await prices.getByText("$7.99", { exact: true }).waitFor();
  if (!(await prices.getByRole("button", { name: "Sign in to continue" }).isDisabled())) fail("a guest can start checkout");
  await page.locator('input[name="email"]').fill("new-signup@example.invalid");
  await page.locator('input[name="password"]').fill("no-real-password-123");
  const register = page.getByRole("button", { name: "Register", exact: true });
  await register.click();
  if (state.registrations) fail("signup sent without 21+ and terms consent");
  await page.locator('input[name="legal_consent"]').check();
  await register.click();
  await page.getByRole("status").filter({ hasText: /check your email/i }).waitFor();
  if (state.registrations !== 1 || state.consent !== true || state.checkoutCalls) fail("unexpected signup or checkout requests");
});

for(const width of [390,1440]) await scenario("free trial and new quote, no retiring offers @"+width,{
 width,expiresIn:null,
 setup:async(ctx,state)=>{
  await membership(ctx,denied);
  await ctx.route("**/api/billing/quote",r=>{
   state.quoteReads=(state.quoteReads||0)+1;
   return r.fulfill({json:{
    enabled:true,mode:"live",
    quotes:state.quoteReads===1
      ? [{plan:"monthly",amount:500,recurring:true,expires_at:null},{plan:"full",amount:2000,recurring:false,expires_at:"2027-02-16T12:00:00Z"}]
      : [{plan:"monthly",amount:999,recurring:true,expires_at:null}],
   }});
  });
  await ctx.route("**/api/checkout",r=>{
   state.checkoutCalls=(state.checkoutCalls||0)+1;return r.fulfill({status:500,json:{error:"guest cannot checkout"}});
  });
 },
},async({go,page,has,fail,state})=>{
 await go("/membership");
 const cta=page.getByRole("button",{name:"New here? Create an account",exact:true});
 await cta.waitFor();
 const ctaBox=await cta.boundingBox();
 if(!ctaBox||ctaBox.y<0||ctaBox.y+ctaBox.height>page.viewportSize().height)fail("free-account CTA not in initial viewport");
 const prices=page.getByRole("region",{name:"Current Premium prices"});
 await prices.getByText(/new paid plan is not available yet/i).waitFor();
 if(await prices.getByText("$5.00",{exact:true}).count()||await prices.getByText("$20.00",{exact:true}).count())fail("retiring price rendered");
 if(await prices.getByRole("button",{name:/checkout/i}).count())fail("staged catalog has checkout CTA");
 if(await has("Community profiles"))fail("stale profile claim");
 await go("/membership");
 await prices.getByText("$9.99",{exact:true}).waitFor();
 if(await prices.locator(".pass-grid>div").count()!==1)fail("expected one monthly offer");
 if(!(await prices.getByRole("button",{name:"Sign in to continue"}).isDisabled()))fail("guest could checkout");
 if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth))fail("signup/pricing overflows viewport");
 await cta.click();
 await page.getByRole("heading",{name:"Create your free account"}).waitFor();
 if(!(await has("No card required"))||!(await has("never converts to a paid plan automatically")))fail("missing no-card/no-charge trial terms");
 if(state.checkoutCalls)fail("guest signup triggered checkout");
});

await scenario("one-table Account: exact offer, trial and paid-through cancellation @390",{
 width:390,
 setup:async(ctx,state)=>{
  const paidUntil="2026-11-14T02:00:00Z";
  state.access="free";state.checkoutCalls=0;state.portalCalls=0;
  await membership(ctx,()=>({json:{
   allowed:state.access!=="free",admin:false,admin_account:false,member_code:"SAMPLE",
   trial_active:state.access==="trial",complimentary_premium:false,
   expires_at:state.access==="paid"?paidUntil:null,
  }}));
  await ctx.route("**/rest/v1/rpc/age_verification_status",r=>r.fulfill({json:{required:false,verified:true,state:"verified",version:1}}));
  await ctx.route("**/api/billing/quote",r=>r.fulfill({json:{
    enabled:true,mode:"test",quotes:[{plan:"monthly",amount:999,recurring:true,expires_at:null}],
  }}));
  await ctx.route("**/api/checkout",r=>{
    state.checkoutCalls++;state.checkoutBody=r.request().postDataJSON();
    return r.fulfill({status:409,json:{error:"Synthetic checkout stopped before any provider call."}});
  });
  await ctx.route("**/api/billing/account",r=>{
    if(r.request().method()==="POST"){
      state.portalCalls++;
      return r.fulfill({status:502,json:{error:"Billing portal unavailable. Please contact support."}});
    }
    return r.fulfill({json:{subscription:state.access==="paid"?{
      status:"active",cancel_at_period_end:true,paid_until:paidUntil,blocked:false,
    }:null}});
  });
 },
},async({go,page,has,fail,state})=>{
 const checkTable=async()=>{
   const table=page.getByRole("region",{name:"Account settings"});
   await table.waitFor();
   if(await table.count()!==1||await table.locator("#access-settings").count()!==1)fail("expected sole account table and Membership row");
   const danger=page.getByRole("heading",{name:"Danger zone",exact:true});
   if(await danger.count()!==1||await table.getByRole("heading",{name:"Danger zone",exact:true}).count())fail("Danger zone must be separate and unique");
   if(await page.getByRole("heading",{name:"Your monthly subscription",exact:true}).count())fail("standalone subscription panel returned");
   if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth))fail("Account horizontal document overflow");
   return table.locator("#access-settings");
 };
 await go("/membership");
 let row=await checkTable();
 await row.getByText(/Free Community · Published picks/).waitFor();
 await row.getByText("See Premium plans",{exact:true}).click();
 const price=row.getByRole("region",{name:"Current Premium prices"});
 await price.getByText("$9.99",{exact:true}).waitFor();
 if(await price.locator(".pass-grid>div").count()!==1||await has("$5.00")||await has("$20.00"))fail("retired or duplicate offer");
 if(await page.getByRole("region",{name:"Current Premium prices"}).count()!==1)fail("duplicate signed-in price section");
 const button=price.getByRole("button",{name:"Try test checkout",exact:true});
 await button.waitFor();
 const clipped=await button.evaluate(el=>{
    const rect=el.getBoundingClientRect(),row=el.closest("#access-settings").getBoundingClientRect();
    return rect.left<row.left-1||rect.right>row.right+1||rect.left<0||rect.right>window.innerWidth+1;
 });
 if(clipped)fail("checkout button clipped in compact Membership row");
 await button.click();
 await page.getByRole("status").filter({hasText:/Synthetic checkout stopped/}).waitFor();
 if(state.checkoutCalls!==1||state.checkoutBody?.plan!=="monthly"||state.checkoutBody?.amount!==999)fail("checkout did not carry displayed exact quote");
 state.access="trial";
 await go("/membership");
 row=await checkTable();
 await row.getByText(/14-day signup trial included/).waitFor();
 if(await page.getByRole("region",{name:"Current Premium prices"}).count()||await row.getByText("See Premium plans",{exact:true}).count())fail("active trial invited paid purchase");
 state.access="paid";
 await go("/membership");
 row=await checkTable();
 await row.getByText(/Canceled · no further renewals/).waitFor();
 if(!(await row.getByText(/Paid through Nov 13, 2026/).count()))fail("lost paid-through display for period-end cancellation");
 const manage=row.getByRole("button",{name:"Manage payment / cancel subscription",exact:true});
 if(await page.getByRole("button",{name:"Manage payment / cancel subscription",exact:true}).count()!==1)fail("billing control not uniquely in Membership row");
 await manage.click();
 await row.getByRole("alert").filter({hasText:/Billing portal unavailable. Please contact support/}).waitFor();
 if(state.portalCalls!==1||state.checkoutCalls!==1)fail("wrong number of synthetic billing calls");
 if(await page.getByRole("region",{name:"Current Premium prices"}).count())fail("paid member sees new purchase section");
});

await scenario("slow access check (loading)", { setup: (ctx) => membership(ctx, allowed, { delay: 4000 }) }, async ({ page, has, fail }) => {
  await page.goto(BASE + FEED, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  if (!(await has("Loading published research"))) fail("no loading state while access is checked");
  if (await has(ACCESS_NOTE)) fail("shows the sign-in note before access is known");
  if (await has(MEMBER_POST)) fail("shows member research before access is known");
  await page.waitForFunction((t) => { document.querySelectorAll("*").forEach((e) => { if (getComputedStyle(e).contentVisibility === "auto") e.style.contentVisibility = "visible"; }); return document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(t.toLowerCase()); }, MEMBER_POST, { timeout: 15000 }).catch(() => fail("member research never appeared after access was granted"));
});

await scenario("membership denied", { setup: (ctx) => membership(ctx, denied) }, async ({ go, has, fail }) => {
  await go(FEED);
  if (!(await has(ACCESS_NOTE))) fail("feed has no access note for a member without access");
  if (await has(MEMBER_POST)) fail("feed shows member research without access");
  await go("/membership");
  if (!(await has("Your account."))) fail("/membership does not show the signed-in account");
});

await scenario("signed in with access", {}, async ({ go, has, fail }) => {
  await go(FEED);
  if (!(await has(MEMBER_POST))) fail("feed hides member research from a member");
  if (await has(ACCESS_NOTE)) fail("feed shows the sign-in note to a member");
  await go("/membership");
  if (!(await has("Your account."))) fail("/membership does not show the account");
});

await scenario("expired session refreshes", {
  expiresIn: -60,
  setup: (ctx, state) => ctx.route("**/auth/v1/token**", (r) => {
    state.refreshed = (state.refreshed || 0) + 1;
    return r.fulfill({ json: { access_token: "smoke-2", refresh_token: "smoke-refresh-2", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user } });
  }),
}, async ({ go, has, fail, state }) => {
  await go("/membership");
  if (!state.refreshed) fail("the expired session was not refreshed");
  if (!(await has("Your account."))) fail("not signed in after a successful refresh");
  await go(FEED);
  if (!(await has(MEMBER_POST))) fail("feed hides member research after refresh");
});

await scenario("expired session, refresh refused", {
  expiresIn: -60,
  setup: async (ctx, state) => {
    await ctx.route("**/auth/v1/token**", (r) => { state.refreshed = (state.refreshed || 0) + 1; return r.fulfill({ status: 400, json: { error: "invalid_grant", error_description: "Refresh Token Not Found" } }); });
    // A signed-out visitor has no access, as the database would answer.
    await membership(ctx, denied);
  },
}, async ({ go, has, fail, state }) => {
  await go("/membership");
  if (!state.refreshed) fail("no refresh was attempted");
  if (!(await has("Join the desk."))) fail("does not fall back to the signed-out page");
  if (await has("Your account.")) fail("still claims to be signed in");
  await go(FEED);
  if (await has(MEMBER_POST)) fail("feed shows member research after the session ended");
});


// Retry cases: switch off the feed's background refreshes (window focus, visibility and its 30 s timer),
// so any recovery can only come from the Retry click. Long timers are swallowed; short ones (supabase-js
// retry backoff, UI timers) run normally.
const isolateRefresh = (ctx) => ctx.addInitScript(() => {
  for (const type of ["focus", "visibilitychange"])
    for (const target of [window, document])
      target.addEventListener(type, (e) => e.stopImmediatePropagation(), true);
  const realInterval = window.setInterval;
  window.setInterval = (fn, ms, ...args) => (ms >= 10000 ? 0 : realInterval(fn, ms, ...args));
});
await scenario("access check fails, then retry", {
  // Every access check fails until Retry is pressed (several components ask; all must fail closed).
  setup: async (ctx, state) => {
    await isolateRefresh(ctx);
    await membership(ctx, () => {
      state.checks = (state.checks || 0) + 1;
      return state.recovered ? { json: allowed } : { status: 500, json: { message: "synthetic failure" } };
    });
  },
}, async ({ page, go, has, fail, state }) => {
  await go(FEED);
  if (!(await has("Research access could not be checked"))) fail("no message when the access check fails");
  // Attribution: with background refresh off, nothing asks again until Retry is clicked.
  const idle = state.checks;
  await page.waitForTimeout(3000);
  if (state.checks !== idle) fail(`access was re-checked ${state.checks - idle} time(s) without Retry; background refresh not isolated`);
  if (await has(MEMBER_POST)) fail("member research shown although access could not be checked (must fail closed)");
  const retry = page.getByRole("button", { name: /retry/i }).first();
  if (!(await retry.count())) return fail("no Retry control");
  state.recovered = true;
  await retry.click();
  // Probe: fire the feed's background triggers too. With Retry disabled (UI_SMOKE_NEGATIVE=retry) this
  // case must still fail, which shows recovery is attributable to the click alone.
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForFunction((t) => { document.querySelectorAll("*").forEach((e) => { if (getComputedStyle(e).contentVisibility === "auto") e.style.contentVisibility = "visible"; }); return document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(t.toLowerCase()); }, MEMBER_POST, { timeout: 15000 }).catch(() => fail("Retry did not recover"));
  if (await has("Research access could not be checked")) fail("error message stays after a successful retry");
});

// A release title shown only once candidate_releases loads (stub data).
const SELECTION = "Sample Runner";
await scenario("dropped request, then retry", {
  // Selections fail at the network level until the connection "comes back"; the stub serves them after.
  setup: async (ctx, state) => {
    await isolateRefresh(ctx);
    await ctx.route("**/rest/v1/candidate_releases**", (r) => {
      state.requests = (state.requests || 0) + 1;
      return state.online ? r.fallback() : r.abort("failed");
    });
  },
}, async ({ page, go, has, fail, state }) => {
  await go(FEED);
  // supabase-js retries network failures with backoff (~7 s here) before reporting the error.
  const shown = await page.waitForFunction(() => document.body.innerText.includes("could not refresh"), null, { timeout: 30000 }).then(() => true, () => false);
  if (!shown) return fail("no message when selections fail to load (waited 30 s)");
  if (await has(SELECTION)) fail("selections shown although their request failed");
  if (!(await has("Published research"))) fail("page shell missing after a dropped request");
  const retry = page.getByRole("button", { name: /retry/i }).first();
  if (!(await retry.count())) return fail("no Retry control after a dropped request");
  // Attribution: with background refresh off, no new selections request happens until Retry.
  const idle = state.requests;
  await page.waitForTimeout(3000);
  if (state.requests !== idle) fail(`selections were re-requested ${state.requests - idle} time(s) without Retry; background refresh not isolated`);
  state.online = true;
  const before = state.requests;
  await retry.click();
  // Probe: fire the feed's background triggers too. With Retry disabled (UI_SMOKE_NEGATIVE=retry) this
  // case must still fail, which shows recovery is attributable to the click alone.
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForFunction((t) => { document.querySelectorAll("*").forEach((e) => { if (getComputedStyle(e).contentVisibility === "auto") e.style.contentVisibility = "visible"; }); return document.body.innerText.includes(t); }, SELECTION, { timeout: 15000 })
    .catch(() => fail("Retry did not bring the selections back"));
  if (!(state.requests > before)) fail("Retry did not request the selections again");
  // The feed clears its error when the whole refresh (selections, access, posts) has finished.
  const cleared = await page.waitForFunction(() => !document.body.innerText.includes("could not refresh"), null, { timeout: 15000 }).then(() => true, () => false);
  if (!cleared) fail("error message stays after a successful retry (waited 15 s)");
});

const shows = (page, t) => page.waitForFunction((t) => { document.querySelectorAll("*").forEach((e) => { if (getComputedStyle(e).contentVisibility === "auto") e.style.contentVisibility = "visible"; }); return document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(t.toLowerCase()); }, t, { timeout: 15000 }).then(() => true, () => false);

// Signed-in navigation through the phone nav's required tabs. A missing tab fails; it is never
// replaced by loading the route directly.
await scenario("signed-in navigation: Zone, Account, Home", {}, async ({ page, go, fail }) => {
  await go("/");
  for (const [href, name, expect] of [["/community", "The Zone", "The Zone"], ["/membership", "Account", "Your account."], ["/", "Home", "Your sports research starts here."]]) {
    // One-time prompts open after load and are excluded by the fixture member's saved choices; close any left.
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
    const tab = page.locator(`.mobile-nav a[href="${href}"]`).filter({ hasText: name }).first();
    // A route's loading screen (e.g. "Loading Community…") briefly replaces the shell; wait for the tab.
    if (!(await tab.waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false))) { fail(`required tab "${name}" (${href}) missing from the phone nav`); continue; }
    await tab.click();
    if (!(await page.waitForURL((u) => u.pathname === href, { timeout: 15000 }).then(() => true, () => false))) { fail(`tab "${name}" did not navigate to ${href}`); continue; }
    if (!(await shows(page, expect))) fail(`${href} missing "${expect}"`);
  }
});

// Research is not a nav tab; check its direct route separately.
// The research lounge was folded into the desks (Mike, Dec 25: one page per sport).
await scenario("latest research opens the NFL desk's research", {}, async ({ page, go, fail }) => {
  await go("/feed?view=latest");
  if (!(await page.waitForURL((u) => u.pathname === "/nfl", { timeout: 15000 }).then(() => true, () => false))) {
    fail("latest research did not open the NFL desk");
  }
});

await scenario("the old NFL games list opens the NFL desk", {}, async ({ page, go, fail }) => {
  await go("/matchups");
  if (new URL(page.url()).pathname !== "/nfl") fail("/matchups did not open /nfl");
  if (!(await shows(page, "Seahawks"))) fail('/nfl missing "Seahawks"');
});

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} auth/core-flow failure(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nAuth/core-flow checklist passed.");
