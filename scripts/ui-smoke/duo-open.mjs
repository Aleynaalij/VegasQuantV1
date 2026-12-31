// iPhone Duo (folding phone) sizes. Synthetic data only; needs the burgundy dev app (VQ_BURGUNDY_PREVIEW=1)
// on UI_SMOKE_URL and scripts/ui-smoke/stub.mjs, like zone-daily-first.mjs.
// Folded (466×678), open upright (626×890) and anything else under 900px keep the phone layout: the tab bar sits at the bottom
// edge, full width. Open sideways (951×589) uses the desktop layout: the tabs dock in the header and
// fit between the logo and the header actions. At every size the page never scrolls sideways, and the
// layout follows a fold or unfold without a reload. The owner's extra Records tab fits too.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const sizes = [
  { name: "folded", width: 466, height: 678, phone: true },
  { name: "open upright", width: 626, height: 890, phone: true },
  // Between the phone and desktop layouts (760–899px) the tab bar once slid half off Home and
  // floated mid-screen in the Zone (Mike, Dec 31); it must stay docked like a phone's.
  { name: "open, 768 wide", width: 768, height: 600, phone: true },
  { name: "open, 880 wide", width: 880, height: 589, phone: true },
  { name: "open sideways", width: 951, height: 589, phone: false },
];
const routes = ["/", "/community", "/soccer", "/membership"];
const session = () => {
  localStorage.setItem("sb-127-auth-token", JSON.stringify({
    access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400 * 400,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
      email: "member@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" },
  }));
  sessionStorage.setItem("vq-prompt-shown", "1");
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
const failures = [];

async function measure(page, phone) {
  return page.evaluate((phone) => {
    // Measure the document itself, not what html/body overflow clipping hides.
    const html = document.documentElement;
    const prev = [html.style.overflowX, document.body.style.overflowX];
    html.style.overflowX = document.body.style.overflowX = "visible";
    const scrollWidth = html.scrollWidth;
    [html.style.overflowX, document.body.style.overflowX] = prev;
    const clipped = (el) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== "visible") return true;
      }
      return false;
    };
    let widest = "";
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > innerWidth + 1 && !clipped(el) && getComputedStyle(el).position !== "fixed") {
        widest = `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} right=${Math.round(r.right)}`;
        break;
      }
    }
    const nav = document.querySelector(".mobile-nav");
    const n = nav?.getBoundingClientRect();
    const problems = [];
    if (!n) problems.push("no tab bar");
    else if (phone) {
      if (Math.round(n.left) !== 0 || Math.round(n.right) !== innerWidth) problems.push(`tab bar spans ${Math.round(n.left)}–${Math.round(n.right)}, not the full width`);
      if (Math.abs(n.bottom - innerHeight) > 1) problems.push(`tab bar bottom ${Math.round(n.bottom)} is not at the screen edge ${innerHeight}`);
    } else {
      if (n.top > 4) problems.push(`tabs are not in the header (top ${Math.round(n.top)})`);
      if (n.left < 0 || n.right > innerWidth) problems.push(`tabs run off screen (${Math.round(n.left)}–${Math.round(n.right)})`);
      const avoid = [".topbar .mobile-brand", ".topbar .top-actions", ".topbar .sdm-toggle", ".topbar .zq-cards-header"];
      for (const sel of avoid) {
        const o = document.querySelector(sel)?.getBoundingClientRect();
        if (!o?.width) continue;
        for (const a of nav.querySelectorAll("a")) {
          const t = a.getBoundingClientRect();
          if (t.left < o.right - 1 && t.right > o.left + 1 && t.top < o.bottom && t.bottom > o.top) {
            problems.push(`tab "${a.innerText.trim()}" overlaps ${sel}`);
          }
        }
      }
    }
    return { scrollWidth, widest, problems, width: innerWidth };
  }, phone);
}

function judge(label, r) {
  if (r.scrollWidth > r.width) failures.push(`${label}: page is ${r.scrollWidth}px wide in a ${r.width}px screen (${r.widest || "no single element named"})`);
  for (const p of r.problems) failures.push(`${label}: ${p}`);
}

async function ready(page) {
  await page.waitForSelector(".mobile-nav", { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())).catch(() => {});
}

try {
  for (const signedIn of [false, true]) {
    const ctx = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 466, height: 678 } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    if (signedIn) await ctx.addInitScript(session);
    const page = await ctx.newPage();
    for (const path of routes) {
      for (const s of sizes) {
        await page.setViewportSize({ width: s.width, height: s.height });
        await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
        await ready(page);
        judge(`${path} ${s.name} ${signedIn ? "signed in" : "signed out"}`, await measure(page, s.phone));
      }
    }
    // Fold and unfold on one page load: the layout follows without a reload.
    for (const path of ["/community", "/"]) {
      await page.setViewportSize({ width: 466, height: 678 });
      await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
      await ready(page);
      const size = (name) => sizes.find((s) => s.name === name);
      for (const s of [size("open sideways"), size("open, 880 wide"), size("open upright"), size("folded"), size("open sideways")]) {
        await page.setViewportSize({ width: s.width, height: s.height });
        await page.waitForTimeout(800);
        judge(`${path} unfold to ${s.name} ${signedIn ? "signed in" : "signed out"}`, await measure(page, s.phone));
      }
    }
    await ctx.close();
  }

  // The owner's view adds the Records tab: the four tabs must still clear the Zone's Daily Cards,
  // Install app, bell and avatar at the narrowest open-sideways widths. The stub says "not admin",
  // so this context answers is_admin itself.
  {
    const ctx = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 900, height: 640 } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await ctx.route("**/rest/v1/rpc/is_admin*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "true" }));
    await ctx.addInitScript(session);
    const page = await ctx.newPage();
    for (const path of ["/community", "/", "/soccer"]) {
      for (const [width, height] of [[900, 640], [951, 589], [1199, 800]]) {
        await page.setViewportSize({ width, height });
        await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
        await ready(page);
        await page.waitForSelector(".mobile-nav a[data-owner]", { timeout: 30000 })
          .catch(() => failures.push(`${path} owner ${width}: Records tab never appeared`));
        judge(`${path} owner ${width}x${height}`, await measure(page, false));
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`duo-open: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("duo-open: folded, open upright and open sideways fit; fold/unfold follows live");
