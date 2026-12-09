// Mobile and navigation regression pass (C2). Synthetic data only; needs the app on :3100 built with
// NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 and scripts/ui-smoke/stub.mjs running (see check.mjs).
// Per route and width, signed out and signed in: no sideways scroll (naming the widest element), the
// fixed phone nav never covers the end of the page, nav targets are tappable and labels are not cut,
// tab and back navigation work, and empty or failing data shows a page rather than a crash.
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

const SHOTS = process.env.UI_SMOKE_SHOTS || "";
const routes = [
  "/", "/feed", "/research", "/feed?view=archive", "/feed?view=parlays", "/matchups", "/matchups/sample-sea-den-2026-10-15",
  "/community", "/membership", "/nba", "/nhl", "/ncaab", "/notifications",
  "/faq", "/about", "/responsible-play", "/no-such-page",
];
const widths = [[320, 640], [360, 740], [390, 844], [1280, 900]];
const session = () => {
  localStorage.setItem("sb-127-auth-token", JSON.stringify({
    access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400 * 400,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
      email: "smoke@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" },
  }));
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
const failures = [];
const note = (label, msg) => failures.push(`${label}: ${msg}`);

async function open(ctx, path, label) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date("2026-10-14T02:00:00Z") });
  const res = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 }).catch((e) => (errors.push(String(e)), null));
  await page.clock.runFor(1500).catch(() => {});
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())).catch(() => {});
  const status = res?.status() ?? 0;
  if (status >= 500 || (status >= 400 && path !== "/no-such-page")) note(label, `HTTP ${status}`);
  return { page, errors };
}

// Layout checks for one rendered page.
async function layout(page, label, phone) {
  const r = await page.evaluate((phone) => {
    const vw = window.innerWidth;
    const overflow = ((r) => { r.forEach((e) => (e.style.overflowX = "visible")); const w = document.documentElement.scrollWidth; r.forEach((e) => (e.style.overflowX = "")); return w; })([document.documentElement, document.body]) - vw;
    let widest = null;
    if (overflow > 1)
      for (const el of document.querySelectorAll("body *")) {
        const b = el.getBoundingClientRect();
        if (b.width && b.right > vw + 1 && getComputedStyle(el).position !== "fixed" && (!widest || b.right > widest.right))
          widest = { right: Math.round(b.right), tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60) };
      }
    const nav = phone ? document.querySelector(".mobile-nav") : null;
    const navBox = nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
    const links = nav ? [...nav.querySelectorAll("a")].map((a) => {
      const b = a.getBoundingClientRect();
      return { text: a.innerText.trim(), w: Math.round(b.width), h: Math.round(b.height), cut: a.scrollWidth > a.clientWidth + 1 };
    }) : [];
    return { overflow, widest, navBox: navBox && { top: navBox.top, height: navBox.height }, links, fatal: document.body.innerText.includes("The desk hit a snag"), text: document.body.innerText.length };
  }, phone);
  if (r.overflow > 1) note(label, `scrolls sideways by ${r.overflow}px` + (r.widest ? ` (widest: <${r.widest.tag} class="${r.widest.cls}"> to ${r.widest.right}px)` : " (no element box overflows; likely a pseudo-element)"));
  if (r.fatal) note(label, "shows the full-page error");
  if (r.text < 40) note(label, `nearly empty page (${r.text} characters)`);
  if (phone) {
    if (!r.navBox) note(label, "phone nav missing");
    for (const l of r.links) {
      if (l.h < 44 || l.w < 40) note(label, `nav "${l.text}" target ${l.w}x${l.h}px (< 44px tall or < 40px wide)`);
      if (l.cut) note(label, `nav label "${l.text}" is cut off`);
    }
    // Scroll to the end: the last visible content must clear the fixed nav.
    if (r.navBox) {
      const end = await page.evaluate(async () => {
        // Scroll until the bottom stops moving: late layout can grow the page after the first jump.
        for (let y = -1, i = 0; i < 8 && y !== scrollY; i++) {
          y = scrollY;
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
          await new Promise((r) => setTimeout(r, 250));
        }
        const nav = document.querySelector(".mobile-nav").getBoundingClientRect();
        let last = null;
        for (const el of document.querySelectorAll("main *, footer *, .vq-footer-links *")) {
          if (el.closest(".mobile-nav") || !el.innerText?.trim() || el.children.length) continue;
          const s = getComputedStyle(el);
          if (s.visibility === "hidden" || s.display === "none" || s.position === "fixed") continue;
          const b = el.getBoundingClientRect();
          if (b.height && (!last || b.bottom > last.bottom)) last = { bottom: b.bottom, text: el.innerText.trim().slice(0, 40) };
        }
        return { navTop: nav.top, last };
      });
      if (end.last && end.last.bottom > end.navTop + 1) note(label, `last content "${end.last.text}" sits ${Math.round(end.last.bottom - end.navTop)}px under the fixed nav`);
    }
  }
}

for (const signedIn of [false, true])
  for (const [width, height] of widths) {
    const phone = width < 760;
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    if (signedIn) await ctx.addInitScript(session);
    // The stub answers unknown RPCs with null; the inbox RPC always returns this object shape
    // (supabase/migrations/20261017015506_social_notification_system.sql), so answer with it.
    await ctx.route("**/rest/v1/rpc/notification_inbox", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [], snapshot_at: "2026-10-14T02:00:00Z" }) }));
    for (const path of routes) {
      const label = `${path} @${width}${signedIn ? " signed in" : ""}`;
      const before = failures.length;
      const { page, errors } = await open(ctx, path, label);
      await layout(page, label, phone);
      if (errors.length) note(label, `page error · ${errors[0].slice(0, 160)}`);
      if (SHOTS && (width === 390 || width === 320) && ["/", "/feed", "/membership"].includes(path))
        await page.screenshot({ path: `${SHOTS}/${path.replace(/\W+/g, "_") || "home"}-${width}${signedIn ? "-in" : ""}.png`, fullPage: false });
      await page.close();
      console.log(`${failures.length > before ? "FAIL" : "ok  "} ${label}`);
    }
    await ctx.close();
  }

// Tab and back navigation through the floating tab bar, on a phone and on desktop (there is no sidebar). The required tabs are a fixed
// contract: each must be present and visible, and must navigate when tapped. A missing tab fails; it is
// never replaced by loading the route directly.
const REQUIRED_TABS = [["/community", "The Zone"], ["/membership", "Account"], ["/", "Home"]];
for (const [width, height, sel] of [[390, 844, ".mobile-nav"], [1280, 900, ".mobile-nav"]]) {
  const label = `navigation @${width}`;
  const before = failures.length;
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  await sabotage(ctx);
  const { page, errors } = await open(ctx, "/", label);
  // open() freezes timers for layout snapshots; real navigation needs them running.
  await page.clock.resume();
  const visited = ["/"];
  for (const [href, name] of REQUIRED_TABS) {
    await page.waitForLoadState("networkidle").catch(() => {});
    const tab = page.locator(`${sel} a[href="${href}"]`).filter({ hasText: name }).first();
    // A route's loading screen (e.g. "Loading Community…") briefly replaces the shell; wait for the tab.
    if (!(await tab.waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false))) { note(label, `required tab "${name}" (${href}) missing from ${sel}`); continue; }
    await tab.click();
    const ok = await page.waitForURL((u) => u.pathname + u.search === href, { timeout: 15000 }).then(() => true, () => false);
    if (!ok) { note(label, `tab "${name}" did not navigate to ${href} (at ${page.url()})`); continue; }
    visited.push(href);
  }
  for (let i = visited.length - 2; i >= 0; i--) {
    await page.goBack().catch(() => {});
    // Client-side navigation commits the URL after goBack resolves: wait for it, then compare.
    await page.waitForURL((u) => u.pathname + u.search === visited[i], { timeout: 15000 }).catch(() => {});
    const now = new URL(page.url());
    if (now.pathname + now.search !== visited[i]) note(label, `back went to ${now.pathname + now.search}, expected ${visited[i]}`);
  }
  if (errors.length) note(label, `page error · ${errors[0].slice(0, 160)}`);
  await ctx.close();
  console.log(`${failures.length > before ? "FAIL" : "ok  "} ${label} (${visited.join(" → ")}, then back)`);
}

const RESEARCH_HUB = "/research";
const RESEARCH_ENTRY = "/feed?view=latest";
const RESEARCH_FEED = "/feed?view=archive";
const RESEARCH_SUBTITLE = "Vegas Quant’s picks with their case, risks and observed price";
// Empty and failing data. Empty: every table read returns [] (RPCs keep their documented object
// shapes from the stub). Failing: every REST call, RPCs included, returns HTTP 500. The page must still
// render a shell with readable content, no uncaught error and no sideways scroll.
for (const [mode, fulfill] of [
  ["empty data", (route) => route.request().url().includes("/rest/v1/rpc/") ? route.fallback() : route.fulfill({ contentType: "application/json", body: "[]" })],
  ["failing data", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"synthetic failure"}' })],
])
  // Test the canonical hub, its old lobby entry, and the preserved legacy archive separately.
  for (const path of ["/", RESEARCH_HUB, RESEARCH_ENTRY, RESEARCH_FEED, "/matchups", "/community", "/nhl"]) {
    const label = `${path} @390 ${mode}`;
    const before = failures.length;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await ctx.route("**/rest/v1/**", fulfill);
    if (mode === "empty data") await ctx.route("**/rest/v1/rpc/sports_slate", route => {
      const sport = route.request().postDataJSON().p_sport;
      return route.fulfill({json:{version:1,sport,access:true,games:[],facts:[],markets:[],selections:[],results:[]}});
    });
    const { page, errors } = await open(ctx, path, label);
    if (path === RESEARCH_HUB || path === RESEARCH_ENTRY) {
      const canonical = await page.waitForURL(u => u.pathname === RESEARCH_HUB, {timeout:15000}).then(()=>true,()=>false);
      if (!canonical) note(label,"Research entry did not resolve to the canonical hub");
      const shown = await page.getByRole("heading",{name:/The research lounge/}).isVisible().catch(()=>false);
      if (!shown) note(label,"Research hub heading not shown");
      if (mode === "empty data") {
        const empty = await page.getByRole("heading",{name:"No upcoming events returned",exact:true}).waitFor({state:"visible",timeout:30000}).then(()=>true,()=>false);
        if (!empty) note(label,"successful empty research schedule not shown");
      } else {
        const partial = await page.getByText("Partial coverage",{exact:true}).waitFor({state:"visible",timeout:30000}).then(()=>true,()=>false);
        if (!partial) note(label,"research failure disguised as an empty schedule");
        const retry = await page.getByRole("button",{name:"Retry unavailable sources",exact:true}).isVisible().catch(()=>false);
        if (!retry) note(label,"research source failure has no retry");
      }
    }
    if (path === RESEARCH_FEED) {
      // Prove ResearchFeed itself rendered: no redirect, and its own subtitle is on screen.
      const at = new URL(page.url());
      if (at.pathname + at.search !== RESEARCH_FEED) note(label, `redirected to ${at.pathname + at.search}; ResearchFeed not exercised`);
      if (!(await page.getByText(RESEARCH_SUBTITLE).first().isVisible().catch(() => false))) note(label, "ResearchFeed subtitle not shown");
      // Failing data must surface the feed's error with Retry, not a blank or silent page.
      if (mode === "failing data") {
        const shown = await page.getByRole("button", { name: /retry/i }).first().waitFor({ state: "visible", timeout: 30000 }).then(() => true, () => false);
        if (!shown) note(label, "no Retry after the feed's requests failed");
      }
    }
    await layout(page, label, true);
    if (errors.length) note(label, `page error · ${errors[0].slice(0, 160)}`);
    await ctx.close();
    console.log(`${failures.length > before ? "FAIL" : "ok  "} ${label}`);
  }

await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} mobile/navigation failure(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nMobile/navigation pass passed.");
