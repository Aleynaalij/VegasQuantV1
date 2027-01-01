import { checkSoccerDesk } from "./soccer-desk.mjs";
// UI smoke test: every key page renders at phone and desktop width, signed out and in,
// without crashing, without sideways scroll, and with its main content.
// Needs the app on :3100 built with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 and the stub running.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);

const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const pages = [
  // "/" is the neutral lobby; the NFL desk (next kickoff, game rows) is /nfl.
  {
    path: "/",
    expect: ["Your sports research starts here.", "VQ Tonight", "21+"],
  },
  { path: "/nfl", expect: ["Next kickoff", "21+"] },
  { path: "/feed", expect: ["The Zone", "Join the conversation"] },
  { path: "/feed?view=injury", expect: ["The Zone"] },
  {
    path: "/feed?view=parlays",
    expect: ["Sample Sunday sleeper parlay", "3-leg parlay"],
  },
  { path: "/feed?view=wins", expect: ["Five legs. One $218 win."] },
  { path: "/matchups", expect: ["Seahawks"] },
  {
    path: "/matchups/sample-sea-den-2026-10-15",
    expect: ["Follow Seahawks", "Follow Broncos"],
  },
  // Records are admin-only; anyone else following an old link lands on Home, not a dead end.
  { path: "/history", expect: ["Your sports research starts here."] },
  { path: "/performance", expect: ["Your sports research starts here."] },
  { path: "/community", expect: [] },
  { path: "/membership", expect: [] },
  { path: "/methodology", expect: [] },
  { path: "/no-such-page", expect: [] },
];
const signedIn = [
  { path: "/membership", expect: ["Your account", "Danger zone"] },
  { path: "/", expect: ["Your sports research starts here."] },
  { path: "/nfl", expect: ["Next kickoff"] },
  {
    path: "/community",
    expect: [
      "The Zone",
      "For you",
      "Dealer only",
      "SampleMember",
      "Sample post body.",
    ],
  },
  { path: "/history", expect: ["Your sports research starts here."] },
];
const admin = [
  {
    path: "/history",
    expect: [
      "Vegas Quant published record",
      "Profit at published prices",
      "1 graded pick was published without a price",
      "Beat the close",
      "1–1–1",
    ],
  },
  {
    path: "/performance",
    expect: ["By sport", "Research model vs the market", "Too close to call"],
  },
];
const session = (returning = false) => {
  if (returning) sessionStorage.setItem("vq-prompt-shown", "profile");
  const exp = Math.floor(Date.now() / 1000) + 86400 * 400;
  localStorage.setItem(
    "sb-127-auth-token",
    JSON.stringify({
      access_token: "smoke",
      token_type: "bearer",
      expires_in: 86400,
      expires_at: exp,
      refresh_token: "smoke",
      user: {
        id: "00000000-0000-0000-0000-000000000001",
        aud: "authenticated",
        role: "authenticated",
        email: "smoke@example.com",
        app_metadata: {},
        user_metadata: returning ? { vq_welcome_version: 1 } : {},
        created_at: "2026-10-01T00:00:00Z",
      },
    }),
  );
};

const browser = await chromium.launch(
  process.env.PLAYWRIGHT_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE }
    : {},
);
const failures = [];
for (const [list, auth, isAdmin] of [
  [pages, false, false],
  [signedIn, true, false],
  [admin, true, true],
])
  for (const [width, height] of [
    [390, 844],
    [1280, 900],
  ]) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      reducedMotion: "reduce",
    });
    if (auth) await ctx.addInitScript(session);
    if (isAdmin)
      await ctx.route("**/rest/v1/rpc/is_admin", (route) =>
        route.fulfill({ contentType: "application/json", body: "true" }),
      );
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date("2026-10-14T02:00:00Z") });
    for (const { path, expect } of list) {
      const label = `${path} @${width}${isAdmin ? " admin" : auth ? " signed in" : ""}`;
      const before = failures.length;
      const errors = [];
      page.removeAllListeners("pageerror");
      page.on("pageerror", (e) => errors.push(e.message));
      const res = await page
        .goto(BASE + path, { waitUntil: "networkidle", timeout: 45000 })
        .catch((e) => (errors.push(String(e)), null));
      await page.clock.runFor(1500).catch(() => {});
      await page.evaluate(() =>
        document.querySelectorAll("dialog[open]").forEach((d) => d.close()),
      );
      // Long lists use content-visibility: auto, so cards below the fold are skipped from rendering
      // and from innerText until scrolled to. Render everything before reading the page's text.
      await page
        .addStyleTag({
          content: "* { content-visibility: visible !important; }",
        })
        .catch(() => {});
      const status = res?.status() ?? 0;
      if (auth && path === "/membership") {
        const panels = await page
          .getByRole("heading", { name: "Verify your age · 21+", exact: true })
          .count();
        if (panels !== 1)
          failures.push(
            `${label}: expected one age verification panel, found ${panels}`,
          );
      }
      if (status >= 500 || (status >= 400 && path !== "/no-such-page"))
        failures.push(`${label}: HTTP ${status}`);
      if (errors.length)
        failures.push(`${label}: page error · ${errors[0].slice(0, 200)}`);
      if (path === "/") {
        // The neutral lobby: no sport selected, no NFL-only claims, no simulator teaser. The one
        // allowed mention is VQ Intelligence's labelled, non-interactive "Coming soon" card (Mike,
        // LOBBY-POLISH-02); the old swipe teaser and any other simulator promo stay banned.
        const lobby = await page.evaluate(() => {
          const all = document.body.innerText;
          const intel = document.querySelector(".vq-intel")?.innerText || "";
          return {
            selected: document.querySelectorAll(
              "nav.sport-switch a[aria-current=page]",
            ).length,
            edge: all.includes("MINIMUM EDGE"),
            teaser:
              /Swipe left for Simulator/.test(all) ||
              /Simulator\s*Coming soon/.test(all.replace(intel, "")),
          };
        });
        if (lobby.selected)
          failures.push(`${label}: a sport chip is selected on the lobby`);
        if (lobby.edge)
          failures.push(`${label}: NFL-only MINIMUM EDGE claim on the lobby`);
        if (lobby.teaser)
          failures.push(`${label}: lobby shows the simulator teaser`);
      }
      if (path === "/nfl") {
        // The next-kickoff card leads the NFL desk, open and visible; the simulator stays off until it ships.
        const kickoff = await page.evaluate(() => {
          const card = document.querySelector(".home-brief");
          return (
            !!card &&
            !card.closest("details") &&
            card.getBoundingClientRect().height > 0
          );
        });
        if (!kickoff)
          failures.push(
            `${label}: next-kickoff card not shown on the NFL desk`,
          );
        const teaser = await page.evaluate(() =>
          /Swipe left for Simulator|Simulator\s*Coming soon/.test(
            document.body.innerText,
          ),
        );
        if (teaser)
          failures.push(
            `${label}: the NFL desk still shows the simulator teaser`,
          );
        // Game rows open with a chevron, not a "Tap to expand" label.
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll(".vq-game-row > summary")].map((s) => ({
            chevron: !!s.querySelector(".vq-expand-chevron"),
            label: /tap to expand/i.test(s.innerText),
          })),
        );
        if (rows.some((r) => !r.chevron || r.label))
          failures.push(
            `${label}: game rows lack the chevron or still say "Tap to expand"`,
          );
        await page
          .locator(".ruby-home-details")
          .evaluateAll((nodes) => nodes.forEach((node) => (node.open = true)));
      }
      const state = await page.evaluate(() => ({
        overflow:
          ((r) => {
            r.forEach((e) => (e.style.overflowX = "visible"));
            const w = document.documentElement.scrollWidth;
            r.forEach((e) => (e.style.overflowX = ""));
            return w;
          })([document.documentElement, document.body]) - window.innerWidth,
        text: document.body.innerText,
        fatal: document.body.innerText.includes("The desk hit a snag"),
      }));
      if (state.overflow > 1)
        failures.push(`${label}: scrolls sideways by ${state.overflow}px`);
      if (state.fatal) failures.push(`${label}: shows the full-page error`);
      // The Records tab is in the menu for the admin only.
      const recordsTabs = await page
        .locator(`.mobile-nav a[href="/history"]`)
        .count();
      if (recordsTabs !== (isAdmin ? 1 : 0))
        failures.push(`${label}: ${recordsTabs} Records tab(s) in the menu`);
      for (const t of expect)
        if (
          !state.text
            .replace(/\s+/g, " ")
            .toLowerCase()
            .includes(t.toLowerCase())
        )
          failures.push(`${label}: missing "${t}"`);
      console.log(`${failures.length > before ? "FAIL" : "ok  "} ${label}`);
    }
    await ctx.close();
  }
// A cached/static /membership document may have been built in a different Eastern year.
// Use the same server artifact on both sides of New Year's midnight; without a stable
// initial footer snapshot, at least one of these cold navigations hydrates a different
// year than the pre-rendered HTML. Do not change the main smoke's existing frozen clock.
for (const [instant, expected] of [
  ["2027-01-01T04:59:00Z", 2026],
  ["2027-01-01T05:01:00Z", 2027],
]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const before = failures.length;
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.install({ time: new Date(instant) });
    const response = await page.goto(BASE + "/membership", { waitUntil: "networkidle", timeout: 45_000 });
    if (!response?.ok()) throw new Error("membership SSR response unavailable");
    const preRendered = await page.evaluate(html => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      return doc.querySelector(".vq-footer > small")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    }, await response.text());
    if (!preRendered.startsWith("© JourneyBuilt, LLC."))
      failures.push(`footer SSR @${instant}: expected stable year-neutral text, got "${preRendered}"`);
    await page.clock.runFor(1500);
    const hydrated = await page.locator(".vq-footer > small").innerText();
    if (!hydrated.replace(/\s+/g, " ").trim().startsWith(`© ${expected} JourneyBuilt, LLC.`))
      failures.push(`footer year @${instant}: expected Eastern ${expected}, got "${hydrated}"`);
    if (errors.length) failures.push(`footer hydration @${instant}: ${errors[0]}`);
    if (failures.length === before) console.log(`ok footer static SSR → Eastern ${expected} @390 (${instant})`);
  } catch (error) {
    failures.push(`footer year @${instant}: ${error}`);
  } finally {
    await ctx.close();
  }
}

try {
  await checkSoccerDesk(browser, BASE, session);
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(
    `\n${failures.length} UI smoke failure(s):\n- ${failures.join("\n- ")}`,
  );
  process.exit(1);
}
console.log("\nUI smoke passed.");
