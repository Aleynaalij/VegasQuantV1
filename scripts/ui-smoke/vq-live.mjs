// Vegas Quant Live viewer on the VQL-001 v2 contract (#669, #670, #671). Synthetic data only; needs
// the burgundy dev app with VQ_DESIGN_FIXTURES=1 on UI_SMOKE_URL and scripts/ui-smoke/stub.mjs.
// 1. Flag: /live and /live/<slug> are 404 unless VQ_LIVE_DIRECTORY_ENABLED=1. Enabled, /live has no
//    directory source yet, so it must say the guide is unavailable and offer no player.
// 2. Responsive: every scenario at phone, folded/open Duo and desktop widths: no sideways scroll,
//    no viewer counts, a 16:9 player box, and the right state (live/unknown/unavailable/empty).
// 3. Mounted behavior: 21+ before any player; the iframe only with a lease; keyboard load without
//    a jump; hiding the page drops it; a refused renewal ("stop") and an unanswered one ("lapse")
//    close it by the lease's end; a held lease renews; LIVE lapses to Status unknown when its
//    receipt ends; a slow older response never overrides a newer one ("late").
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const FLAG = process.env.VQ_LIVE_DIRECTORY_ENABLED === "1";
const sizes = [[375, 812], [390, 844], [430, 932], [466, 678], [626, 890], [951, 589], [900, 700], [1199, 800], [1440, 900]];
const preview = (q) => `/design-preview/live?${q}`;
const EMBED = "https://www.youtube-nocookie.com/embed/VQTEST00001?playsinline=1";
const failures = [];
const fail = (label, msg) => failures.push(`${label}: ${msg}`);

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});

async function context(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 900, hasTouch: true });
  // The embed is never fetched from YouTube in CI: answer it with an empty page.
  await ctx.route(/^https:\/\/www\.youtube-nocookie\.com\//, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|www\.youtube-nocookie\.com)/, (r) => r.abort());
  await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "1"));
  return ctx;
}

const errorsOf = new WeakMap();
async function open(page, path, label, settled = '.vql:not([data-guide="loading"])') {
  if (!errorsOf.has(page)) { errorsOf.set(page, []); page.on("pageerror", (e) => errorsOf.get(page).push(e.message)); }
  const res = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector(settled, { timeout: 120000 }).catch(() => fail(label, `never left "Checking the guide"`));
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())).catch(() => {});
  if (!res || res.status() !== 200) fail(label, `HTTP ${res?.status()}`);
}

async function layout(page, label) {
  const r = await page.evaluate(() => {
    const html = document.documentElement;
    const prev = [html.style.overflowX, document.body.style.overflowX];
    html.style.overflowX = document.body.style.overflowX = "visible";
    const sw = html.scrollWidth;
    [html.style.overflowX, document.body.style.overflowX] = prev;
    const root = document.querySelector(".vql");
    return {
      sw, width: innerWidth, guide: root?.getAttribute("data-guide"),
      empty: document.querySelector(".vql-empty")?.getAttribute("data-kind") ?? null,
      counts: /\d[\d,.]*\s*(k\s*)?(viewers|watching)/i.test(root?.innerText || ""),
      chips: [...document.querySelectorAll(".vql-chip")].map((c) => c.textContent.trim()),
      featured: document.querySelector(".vql-featured .vql-chip")?.textContent.trim() ?? null,
      frames: [...document.querySelectorAll(".vql-frame")].map((f) => { const b = f.getBoundingClientRect(); return b.width / b.height; }),
      iframes: document.querySelectorAll(".vql-frame iframe").length,
      ageGate: document.querySelectorAll(".vql-age").length,
    };
  });
  if (r.sw > r.width) fail(label, `page is ${r.sw}px wide in ${r.width}px`);
  if (r.counts) fail(label, "shows a viewer count");
  for (const ratio of r.frames) if (Math.abs(ratio - 16 / 9) > 0.02) fail(label, `player box ratio ${ratio.toFixed(3)}, not 16:9`);
  return r;
}

const until = async (page, fn, arg, ms) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);
const iframeCount = (page) => page.locator(".vql-frame iframe").count();

async function loadPlayer(page, label) {
  if (!(await page.locator(".vql-load").isDisabled().catch(() => false))) fail(label, "Load is enabled before the 21+ acknowledgment");
  await page.locator(".vql-load").click({ force: true, timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(500);
  if (await iframeCount(page)) { fail(label, "player mounted without the 21+ acknowledgment"); return false; }
  if (!(await page.getByLabel("I confirm I am 21 or older.").focus({ timeout: 5000 }).then(() => true, () => false))) { fail(label, "no 21+ acknowledgment box"); return false; }
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  if (!(await page.locator(".vql-load").evaluate((b) => b === document.activeElement).catch(() => false))) fail(label, "Load is not the next keyboard stop after the 21+ box");
  const before = await page.locator(".vql-frame").boundingBox();
  const scrollBefore = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  const ok = await page.locator(`.vql-frame iframe[src="${EMBED}"]`).waitFor({ timeout: 10000 }).then(() => true, () => false);
  if (!ok) { fail(label, "player did not load with a lease"); return false; }
  const after = await page.locator(".vql-frame").boundingBox();
  if (before && after && Math.abs(before.height - after.height) > 1) fail(label, `player box jumped ${before.height}→${after.height}`);
  if (Math.abs((await page.evaluate(() => scrollY)) - scrollBefore) > 1) fail(label, "page scrolled when the player loaded");
  if (/autoplay/.test((await page.locator(".vql-frame iframe").getAttribute("allow")) || "")) fail(label, "player allows autoplay");
  return true;
}

try {
  // 1. Feature flag.
  {
    const ctx = await context(390, 844);
    const page = await ctx.newPage();
    for (const path of ["/live", "/live/sample-late-line"]) {
      const res = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
      const want = FLAG && path === "/live" ? 200 : 404;
      const label = `${path} flag ${FLAG ? "on" : "off"}`;
      if (want === 404 && res?.status() !== 404) {
        // App Router streaming may already have sent 200: then it must be the noindex not-found page.
        const noindex = await page.locator('meta[name="robots"][content*="noindex"]').first()
          .waitFor({ state: "attached", timeout: 60000 }).then(() => true, () => false);
        if (!noindex || (await page.locator(".vql").count())) fail(label, `HTTP ${res?.status()} without the not-found page`);
      } else if (res?.status() !== want) fail(label, `HTTP ${res?.status()}, expected ${want}`);
      if (want === 200) {
        await page.waitForSelector('.vql[data-guide="unavailable"]', { timeout: 120000 }).catch(() => fail(label, "does not say the guide is unavailable"));
        if (await page.locator(".vql-row, .vql-age, .vql-frame").count()) fail(label, "shows shows or a player with no directory source");
      }
    }
    await ctx.close();
  }

  // 2. Responsive states at every width.
  for (const [width, height] of sizes) {
    const ctx = await context(width, height);
    const page = await ctx.newPage();
    const at = `@${width}`;
    const check = async (q, label, expect) => { await open(page, preview(q), `${label} ${at}`); const r = await layout(page, `${label} ${at}`); expect(r, (m) => fail(`${label} ${at}`, m)); };

    await check("scenario=guide", "guide", (r, f) => {
      if (r.featured !== "Live") f(`featured chip "${r.featured}", expected Live`);
      if (!r.chips.includes("Status unknown")) f("the started show without evidence is not Status unknown");
    });
    await check("scenario=stale", "stale", (r, f) => { if (r.chips.includes("Live")) f("stale evidence shows Live"); if (r.featured !== "Status unknown") f(`featured "${r.featured}"`); });
    await check("scenario=upnext", "upnext", (r, f) => { if (r.featured !== "Scheduled" || r.chips.includes("Live")) f(`featured "${r.featured}"`); });
    await check("scenario=empty", "empty", (r, f) => { if (r.empty !== "empty") f(`empty state "${r.empty}"`); });
    for (const sc of ["error", "malformed"]) await check(`scenario=${sc}`, sc, (r, f) => { if (r.guide !== "unavailable" || r.chips.length) f(`guide "${r.guide}" with ${r.chips.length} chips`); });
    await check("scenario=guide&show=sample-late-line", "live show", (r, f) => { if (r.ageGate !== 1 || r.iframes) f("no 21+ gate, or a player before it"); });
    await check("scenario=unavailable&show=sample-late-line", "unavailable show", (r, f) => { if (r.ageGate || r.iframes || r.chips[0] !== "Unavailable") f(`chip "${r.chips[0]}", gate ${r.ageGate}`); });
    await check("scenario=stale&show=sample-late-line", "stale show", (r, f) => { if (r.chips.includes("Live")) f("Live without fresh evidence"); });
    await check("scenario=upnext&show=sample-long-name", "long names", (r, f) => { if (r.ageGate || r.iframes) f("player offered for a scheduled show"); });
    await check("scenario=guide&show=no-such-show", "unknown show", (r, f) => { if (r.empty !== "not-on-guide") f(`state "${r.empty}"`); });
    for (const e of errorsOf.get(page) || []) fail(at, `page error: ${e}`);
    await ctx.close();
  }

  // 3. Mounted player and receipts.
  for (const [width, height] of [[390, 844], [626, 890], [1440, 900]]) {
    const ctx = await context(width, height);
    const page = await ctx.newPage();
    const at = `@${width}`;
    await open(page, preview("scenario=guide&show=sample-late-line"), `access ${at}`);
    if (await loadPlayer(page, `access ${at}`)) {
      await layout(page, `loaded ${at}`);
      // Hidden page: player and lease dropped; on return a new acknowledgment and tap are needed.
      await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
      if (!(await until(page, () => !document.querySelector(".vql-frame iframe"), null, 3000))) fail(`hide ${at}`, "player kept running while hidden");
      await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
      if (!(await until(page, () => !!document.querySelector(".vql-age"), null, 15000)) || (await iframeCount(page))) fail(`hide ${at}`, "player came back without a new tap");
      else if (!(await page.locator(".vql-load").isDisabled())) fail(`hide ${at}`, "21+ acknowledgment was not asked again");
    }
    for (const e of errorsOf.get(page) || []) fail(at, `page error: ${e}`);
    await ctx.close();
  }

  // Receipt timing (one width; each case waits on real 15 s leases).
  {
    const ctx = await context(390, 844);
    const page = await ctx.newPage();
    await open(page, preview("scenario=stop&show=sample-late-line"), "stop");
    if (await loadPlayer(page, "stop")) {
      const closed = await until(page, () => !document.querySelector(".vql-frame iframe") && /stream was stopped/i.test(document.querySelector(".vql-frame")?.textContent || ""), null, 17000);
      if (!closed) fail("stop", "player still open after its renewal was refused");
    }
    await open(page, preview("scenario=lapse&show=sample-late-line"), "lapse");
    if (await loadPlayer(page, "lapse")) {
      const t0 = Date.now();
      const closed = await until(page, () => !document.querySelector(".vql-frame iframe"), null, 17000);
      const took = Date.now() - t0;
      if (!closed) fail("lapse", "player outlived its 15 s lease with no renewal");
      else if (took < 12000) fail("lapse", `closed after ${took} ms, before the lease ended`);
      if (!/player closed/i.test((await page.locator(".vql-frame").textContent()) || "")) fail("lapse", "no explanation after closing");
    }
    await open(page, preview("scenario=guide&show=sample-late-line"), "renew");
    if (await loadPlayer(page, "renew")) {
      await page.waitForTimeout(21000);
      if ((await iframeCount(page)) !== 1) fail("renew", "player closed although every renewal was granted");
    }
    await open(page, preview("scenario=expire"), "expire");
    const startChip = await page.locator(".vql-featured .vql-chip").textContent();
    if (startChip?.trim() !== "Live") fail("expire", `starts as "${startChip}", expected Live`);
    if (!(await until(page, () => document.querySelector(".vql-featured .vql-chip")?.textContent.trim() === "Status unknown", null, 12000))) fail("expire", "still Live after its receipt ended");
    const seen = new Set();
    await page.goto(BASE + preview("scenario=late"), { waitUntil: "domcontentloaded", timeout: 180000 });
    await page.waitForSelector(".vql-chip", { timeout: 120000 }).catch(() => fail("late", "guide never rendered"));
    for (let i = 0; i < 40; i++) { for (const c of await page.locator(".vql-chip").allTextContents()) seen.add(c.trim()); await page.waitForTimeout(200); }
    if (seen.has("Live")) fail("late", "a slow, older response showed Live after a newer one said unavailable");
    if (!seen.has("Unavailable")) fail("late", `never showed the newer answer (saw ${[...seen].join(", ") || "nothing"})`);
    for (const e of errorsOf.get(page) || []) fail("timing", `page error: ${e}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`vq-live: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`vq-live: flag ${FLAG ? "on" : "off"} honored; every state at ${sizes.length} widths; 21+, lease, hide, stop, lapse, renew, expiry and late-response checks pass`);
