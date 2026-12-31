// Vegas Quant Live viewer (#669). Synthetic data only; needs the burgundy dev app with
// VQ_DESIGN_FIXTURES=1 on UI_SMOKE_URL and scripts/ui-smoke/stub.mjs, like zone-daily-first.mjs.
// - /live and /live/<slug> are 404 unless VQ_LIVE_DIRECTORY_ENABLED=1 (then: the honest empty guide).
// - Every scenario at phone, Duo and desktop widths: no sideways scroll, no viewer counts.
// - LIVE only with fresh evidence: the stale and unavailable scenarios never show Live or a player.
// - The player box is 16:9 before and after loading (no jump), loads only after the 21+
//   acknowledgment and a keyboard-operable tap, embeds youtube-nocookie for the fixture ID, and every non-playable state links out.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const FLAG = process.env.VQ_LIVE_DIRECTORY_ENABLED === "1";
const sizes = [[375, 812], [390, 844], [430, 932], [466, 678], [626, 890], [951, 589], [900, 700], [1199, 800], [1440, 900]];
const preview = (q) => `/design-preview/live?${q}`;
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

async function open(page, path, label) {
  const errors = [];
  page.removeAllListeners("pageerror");
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector(".vql", { timeout: 120000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close())).catch(() => {});
  if (!res || res.status() !== 200) fail(label, `HTTP ${res?.status()}`);
  return errors;
}

async function layout(page, label) {
  const r = await page.evaluate(() => {
    const html = document.documentElement;
    const prev = [html.style.overflowX, document.body.style.overflowX];
    html.style.overflowX = document.body.style.overflowX = "visible";
    const sw = html.scrollWidth;
    [html.style.overflowX, document.body.style.overflowX] = prev;
    const text = document.querySelector(".vql")?.innerText || "";
    return {
      sw, width: innerWidth,
      counts: /\d[\d,.]*\s*(k\s*)?(viewers|watching)/i.test(text),
      chips: [...document.querySelectorAll(".vql-chip")].map((c) => c.textContent.trim()),
      frames: [...document.querySelectorAll(".vql-frame")].map((f) => { const b = f.getBoundingClientRect(); return b.width / b.height; }),
    };
  });
  if (r.sw > r.width) fail(label, `page is ${r.sw}px wide in ${r.width}px`);
  if (r.counts) fail(label, "shows a viewer count");
  for (const ratio of r.frames) if (Math.abs(ratio - 16 / 9) > 0.02) fail(label, `player box ratio ${ratio.toFixed(3)}, not 16:9`);
  return r;
}

try {
  // Feature flag.
  {
    const ctx = await context(390, 844);
    const page = await ctx.newPage();
    for (const path of ["/live", "/live/sample-late-line"]) {
      const res = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
      const want = FLAG && path === "/live" ? 200 : 404;
      const label = `${path} flag ${FLAG ? "on" : "off"}`;
      if (want === 404 && res?.status() !== 404) {
        // With App Router streaming the shell may already have sent 200: then it must be the
        // noindex not-found page with no Live content (as in launch-audit.mjs and sports-live.mjs).
        const noindex = await page.locator('meta[name="robots"][content*="noindex"]').first()
          .waitFor({ state: "attached", timeout: 60000 }).then(() => true, () => false);
        if (!noindex || (await page.locator(".vql").count())) fail(label, `HTTP ${res?.status()} without the not-found page`);
      } else if (res?.status() !== want) fail(label, `HTTP ${res?.status()}, expected ${want}`);
      if (want === 200) {
        await page.waitForSelector(".vql-empty", { timeout: 120000 }).catch(() => {});
        if (!(await page.getByRole("heading", { name: "No shows on the guide right now" }).count())) fail("/live flag on", "empty guide missing");
      }
    }
    await ctx.close();
  }

  for (const [width, height] of sizes) {
    const ctx = await context(width, height);
    const page = await ctx.newPage();
    const at = `@${width}`;

    // Guide with a verified live show.
    let errors = await open(page, preview("scenario=guide"), `guide ${at}`);
    let r = await layout(page, `guide ${at}`);
    if (r.chips[0] !== "Live") fail(`guide ${at}`, `featured chip "${r.chips[0]}", expected Live`);
    if (!(await page.getByText("On now").count())) fail(`guide ${at}`, "no On now card");

    // Stale evidence: never Live.
    errors.push(...await open(page, preview("scenario=stale"), `stale ${at}`));
    r = await layout(page, `stale ${at}`);
    if (r.chips.includes("Live")) fail(`stale ${at}`, "stale evidence shows Live");
    if (!r.chips.includes("Status unknown")) fail(`stale ${at}`, "no Status unknown chip");
    errors.push(...await open(page, preview("scenario=stale&show=sample-late-line"), `stale show ${at}`));
    r = await layout(page, `stale show ${at}`);
    if (await page.locator(".vql-load, .vql-frame iframe").count()) fail(`stale show ${at}`, "offers a player without fresh evidence");
    if (!(await page.locator('.vql-out[href="https://www.youtube.com/watch?v=VQTEST00001"]').count())) fail(`stale show ${at}`, "no Watch on YouTube fallback");

    // Unavailable and empty.
    errors.push(...await open(page, preview("scenario=unavailable&show=sample-late-line"), `unavailable ${at}`));
    r = await layout(page, `unavailable ${at}`);
    if (await page.locator(".vql-load").count()) fail(`unavailable ${at}`, "offers a player");
    errors.push(...await open(page, preview("scenario=empty"), `empty ${at}`));
    await layout(page, `empty ${at}`);
    if (!(await page.locator('.vql-empty a[href="/community"]').count())) fail(`empty ${at}`, "empty guide has no way on");

    // Up next with a long name; scheduled show page links to the creator's channel.
    errors.push(...await open(page, preview("scenario=upnext"), `upnext ${at}`));
    r = await layout(page, `upnext ${at}`);
    if (!(await page.getByText("Up next").count()) || r.chips.includes("Live")) fail(`upnext ${at}`, "featured is not Up next");
    errors.push(...await open(page, preview("scenario=upnext&show=sample-long-name"), `long ${at}`));
    await layout(page, `long ${at}`);
    errors.push(...await open(page, preview("scenario=guide&show=sample-fight-talk"), `scheduled show ${at}`));
    await layout(page, `scheduled show ${at}`);
    if (!(await page.locator('.vql-out[href="https://www.youtube.com/@vq-sample-host-two"]').count())) fail(`scheduled show ${at}`, "no channel fallback");

    // Live show: keyboard loads the player in the same 16:9 box, scroll position unchanged.
    errors.push(...await open(page, preview("scenario=guide&show=sample-late-line"), `live show ${at}`));
    const before = await page.locator(".vql-frame").boundingBox();
    // 21+ acknowledgment first: the button stays disabled and nothing loads until it is ticked.
    if (!(await page.locator(".vql-load").isDisabled())) fail(`live show ${at}`, "player loads without the 21+ acknowledgment");
    await page.locator(".vql-load").click({ force: true, timeout: 2000 }).catch(() => {});
    if (await page.locator(".vql-frame iframe").count()) fail(`live show ${at}`, "player mounted without the 21+ acknowledgment");
    for (const el of await page.locator(".vql-age > *").all()) {
      const b = await el.boundingBox(); const f = await page.locator(".vql-frame").boundingBox();
      if (b && f && (b.y < f.y - 1 || b.y + b.height > f.y + f.height + 1)) fail(`live show ${at}`, "21+ prompt spills out of the player box");
    }
    await page.getByLabel("I confirm I am 21 or older.").focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    if (!(await page.locator(".vql-load").evaluate((b) => b === document.activeElement))) fail(`live show ${at}`, "Load is not the next keyboard stop after the 21+ box");
    const scrollBefore = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    const iframe = page.locator('.vql-frame iframe[src="https://www.youtube-nocookie.com/embed/VQTEST00001?playsinline=1"]');
    await iframe.waitFor({ timeout: 10000 }).catch(() => fail(`live show ${at}`, "player did not load from the keyboard"));
    const after = await page.locator(".vql-frame").boundingBox();
    if (before && after && Math.abs(before.height - after.height) > 1) fail(`live show ${at}`, `player box jumped ${before.height}→${after.height}`);
    if (Math.abs((await page.evaluate(() => scrollY)) - scrollBefore) > 1) fail(`live show ${at}`, "page scrolled when the player loaded");
    await layout(page, `live show ${at}`);
    if (await iframe.getAttribute("allow").then((a) => /autoplay/.test(a || ""))) fail(`live show ${at}`, "player allows autoplay");

    for (const e of errors) fail(at, `page error: ${e}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`vq-live: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`vq-live: guide, show pages and every state pass at ${sizes.length} widths; flag ${FLAG ? "on" : "off"} honored`);
