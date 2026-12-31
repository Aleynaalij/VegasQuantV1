// Header tap areas on phones and the iPhone Duo (#546 Lane 1 audit, Dec 31). Compact headers draw
// "Login" 16px tall and the bell 22–36px; each header control must still take a tap across at
// least 44px of height (a11y.css floor), measured by hit-testing the page, not the drawn box.
// Needs the burgundy dev app on UI_SMOKE_URL and scripts/ui-smoke/stub.mjs, like duo-open.mjs.
// Negative control: UI_SMOKE_NEGATIVE=1 strips the invisible tap areas; the smoke must then fail.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const MEMBER = { access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 3600, expires_at: 4102444800,
  user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "member@example.com", app_metadata: {}, user_metadata: {} } };
const failures = [];
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  for (const width of [375, 626, 899]) for (const signedIn of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "1"));
    if (signedIn) await ctx.addInitScript((s) => localStorage.setItem("sb-127-auth-token", s), JSON.stringify(MEMBER));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const page = await ctx.newPage();
    for (const path of ["/", "/community", "/nba"]) {
      const who = `${path} @${width} ${signedIn ? "member" : "guest"}`;
      await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 180000 });
      await page.waitForSelector(".topbar .top-actions", { timeout: 120000 });
      await page.waitForFunction((m) => !m || !!document.querySelector(".topbar .top-profile"), signedIn, { timeout: 60000 })
        .catch(() => failures.push(`${who}: signed-in avatar never appeared`));
      await page.waitForTimeout(800);
      await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
      if (process.env.UI_SMOKE_NEGATIVE) await page.addStyleTag({ content: ".topbar .top-actions *::after { content: none !important; } .topbar .top-actions .top-profile { overflow: hidden !important; }" });
      const controls = await page.evaluate(() => [...document.querySelectorAll(".topbar .top-actions :is(a, button)")]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; })
        .map((e) => {
          const r = e.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          let up = 0, down = 0;
          while (up < 40 && cy - up > 0 && e.contains(document.elementFromPoint(cx, cy - up))) up++;
          while (down < 40 && e.contains(document.elementFromPoint(cx, cy + down))) down++;
          return { name: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 24), drawn: Math.round(r.height), hit: up + down - 1 };
        }));
      if (!controls.length) failures.push(`${who}: no header controls found`);
      if (!signedIn && !controls.some((c) => /^log ?in$/i.test(c.name))) failures.push(`${who}: no Login link`);
      for (const c of controls) if (c.hit < 44) failures.push(`${who}: "${c.name}" takes taps across ${c.hit}px (drawn ${c.drawn}px), needs 44`);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(`header-tap-area: ${failures.length} problem(s)\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("header-tap-area: every header control takes taps across 44px at 375/626/899, guest and member");
