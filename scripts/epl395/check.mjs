import { chromium } from "playwright";
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer, request } from "node:http";
import { networkInterfaces } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
const host = "127.0.0.1",
  app = "http://127.0.0.1:3100",
  api = "http://127.0.0.1:54321";
assert.deepEqual(Object.keys(networkInterfaces()), ["lo"]);
const { anon, member, free } = JSON.parse(readFileSync("harness/local.json"));
unlinkSync("harness/local.json");
// Same gateway paths as Supabase. No synthetic responses or injected sessions.
const proxy = createServer((req, res) => {
  const auth = req.url.startsWith("/auth/v1/");
  if (!auth && !req.url.startsWith("/rest/v1/"))
    return res.writeHead(404).end();
  const cors = {
    "access-control-allow-origin": app,
    "access-control-allow-methods": "GET,POST,HEAD,OPTIONS,DELETE,PUT,PATCH",
    "access-control-allow-headers":
      req.headers["access-control-request-headers"] || "*",
    "access-control-expose-headers": "Content-Range",
  };
  if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
  if (req.headers.apikey !== anon) return res.writeHead(401, cors).end();
  const upstream = request(
    {
      hostname: host,
      port: auth ? 9999 : 3000,
      path: req.url.slice(8),
      method: req.method,
      headers: req.headers,
    },
    (reply) => {
      res.writeHead(reply.statusCode, { ...reply.headers, ...cors });
      reply.pipe(res);
    },
  );
  upstream.on("error", () => res.writeHead(502, cors).end());
  req.pipe(upstream);
});
await new Promise((resolve) => proxy.listen(54321, host, resolve));
const next = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--webpack",
    "-H",
    host,
    "-p",
    "3100",
  ],
  {
    env: {
      PATH: process.env.PATH,
      HOME: "/tmp",
      NEXT_TELEMETRY_DISABLED: "1",
      LIVE_SCORES_DISABLED: "1",
      VQ_BURGUNDY_PREVIEW: "1",
      NEXT_PUBLIC_SUPABASE_URL: api,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
    },
    stdio: "ignore",
  },
);
let browser,
  phase = "boot";
async function until(fn) {
  for (let n = 0; n < 120; n++) {
    if (await fn()) return;
    await pause(500);
  }
  throw Error("condition not reached");
}
try {
  await until(async () => {
    try {
      return (await fetch(app + "/soccer")).ok;
    } catch {
      return false;
    }
  });
  browser = await chromium.launch({
    args: ["--disable-background-networking"],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    [app, api].includes(new URL(route.request().url()).origin)
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  // Walk normal browser onboarding without manipulating localStorage or dialog state.
  const refresh = page.locator("dialog.app-refresh-dialog[open]");
  await page.addLocatorHandler(refresh, async () => {
    await refresh.getByRole("checkbox").check();
    await refresh
      .getByRole("button", { name: "Continue to Vegas Quant" })
      .click();
  });
  const later = page
    .locator("dialog[open]")
    .getByRole("button", { name: "Maybe later", exact: true });
  await page.addLocatorHandler(later, () => later.click());
  page.on("response", (r) => {
    if (r.url().startsWith(api + "/rest/v1/community_profiles"))
      console.log("Profile read", r.status());
  });
  page.on("pageerror", (e) => console.log("client exception", e.name));
  page.on("requestfailed", (r) => {
    if (r.url().startsWith(api))
      console.log(
        "local request failed",
        new URL(r.url()).pathname,
        r.failure()?.errorText,
      );
  });
  page.on("response", (r) => {
    if (r.url().startsWith(api + "/auth/v1/"))
      console.log(
        "Auth",
        r.request().method(),
        new URL(r.url()).pathname,
        r.status(),
      );
  });
  async function account() {
    // The server renders the form before React attaches the submit handler.
    // The pricing request is initiated by OrdinaryMembership's mount effect.
    await Promise.all([
      page.waitForRequest((r) => r.url() === app + "/api/billing/quote"),
      visit("/membership"),
    ]);
    await page.waitForLoadState("networkidle");
  }
  let logins = 0,
    denials = 0;
  const visit = (path) =>
    page.goto(app + path, { waitUntil: "domcontentloaded" });
  async function login(user) {
    phase = "normal login " + (logins + 1);
    await account();
    const form = page.locator('form:has(input[name="password"])');
    await form.locator("input[name=email]").fill(user.email);
    await form.locator("input[name=password]").fill(user.password);
    assert.ok(await form.evaluate((f) => f.checkValidity()));
    const [r] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().startsWith(api + "/auth/v1/token?grant_type=password") &&
          r.request().method() === "POST",
      ),
      form.getByRole("button", { name: "Sign in", exact: true }).click(),
    ]);
    assert.equal(r.status(), 200);
    const session = await r.json();
    assert.equal(session.user.id, user.id);
    assert.equal(session.user.role, "authenticated");
    const who = await fetch(api + "/auth/v1/user", {
      headers: {
        apikey: anon,
        authorization: "Bearer " + session.access_token,
      },
    });
    assert.ok(who.ok && (await who.json()).id === user.id);
    await page.waitForURL(app + "/");
    phase = "shared Home NHL and replay " + (logins + 1);
    await page.locator(".h3-tool-drawer summary").click();
    const rail = page.locator(".h3-replays");
    const skater = page
      .locator(".nr-head")
      .getByText("Fixture Skater", { exact: true });
    if (user === member) {
      await rail.getByText("NFL replays", { exact: true }).waitFor();
      await skater.waitFor();
      await page
        .locator(".nr-pick")
        .getByText("+155", { exact: true })
        .waitFor();
      await rail.locator('a[href="/replays?sport=nfl"]').click();
      await page.locator(".replays-tabs").waitFor();
    } else {
      await page.waitForLoadState("networkidle");
      assert.equal(await rail.count(), 0);
      assert.equal(await skater.count(), 0);
      await visit("/replays?sport=nfl");
      await page.getByText(/Game replays are for members/).waitFor();
    }
    console.log(
      "PASS shared Home NHL scorer and replay access",
      user === member ? "member" : "free",
    );
    await visit("/");
    phase = "Home to Soccer";
    await page.locator('a[data-sport="soccer"]:visible').first().click();
    await page.waitForURL(app + "/soccer");
    await page.getByText("Fixture United", { exact: true }).first().waitFor();
    logins++;
    console.log("PASS GoTrue password + user, Home to Soccer", logins);
    return session.access_token;
  }
  async function logout() {
    phase = "sign out";
    await account();
    const [done] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().startsWith(api + "/auth/v1/logout") &&
          r.request().method() === "POST",
      ),
      page
        .getByRole("button", { name: "Sign out", exact: true })
        .first()
        .click(),
    ]);
    assert.ok((await done).ok());
    await page.locator("input[name=password]").waitFor();
  }
  async function denied(token) {
    phase = token ? "nonmember denial" : "guest denial";
    const headers = {
      apikey: anon,
      authorization: "Bearer " + (token || anon),
      "content-type": "application/json",
    };
    const slate = await fetch(api + "/rest/v1/rpc/sports_home", {
      method: "POST",
      headers,
      body: JSON.stringify({ p_sport: "soccer", p_days: 10 }),
    });
    const data = await slate.json();
    assert.ok(
      slate.ok &&
        data.games.length === 1 &&
        data.access === false &&
        data.markets.length === 0,
    );
    const quotes = await fetch(
      api + "/rest/v1/sports_book_quotes?select=game_id",
      { headers },
    );
    assert.ok(quotes.ok && (await quotes.json()).length === 0);
    if (!token) {
      const dealer = await fetch(api + "/rest/v1/rpc/community_dealer_feed", {
        method: "POST",
        headers,
        body: JSON.stringify({ p_sport: "soccer", p_limit: 3 }),
      });
      assert.ok([401, 403].includes(dealer.status));
    }
    await page
      .getByText("Sign in as a member to see sportsbook prices.")
      .waitFor();
    assert.equal(
      await page.locator(".soccer-match dl,details.soccer-props").count(),
      0,
    );
    denials++;
    console.log("PASS", phase);
  }
  await visit("/");
  await page.locator('a[data-sport="soccer"]:visible').first().click();
  await page.waitForURL(app + "/soccer");
  await denied();
  await page.getByRole("tab", { name: /Research/ }).click();
  await page
    .getByText("Sign in to view available Dealer publications.")
    .waitFor();
  assert.equal(await page.locator(".h3-dl-soccer").count(), 0);
  await login(member);
  phase = "member fixtures";
  await page.locator(".soccer-three").waitFor();
  await page
    .locator(".soccer-total")
    .getByText(/Older snapshot/)
    .waitFor();
  const props = page.locator("details.soccer-props");
  await props.locator("summary").click();
  for (const p of ["Sample Striker", "Sample Winger"])
    await props.getByText(p).waitFor();
  assert.equal(await props.getByText("Stale Player").count(), 0);
  assert.ok(
    await page.evaluate(
      () => innerWidth === 390 && document.documentElement.scrollWidth <= 391,
    ),
  );
  phase = "research";
  await page.getByRole("tab", { name: /Research/ }).click();
  const tile = page.locator("#desk-panel-soccer-research a.h3-dl-soccer");
  await tile
    .locator(".h3-dl-title")
    .filter({ hasText: /^Synthetic EPL research$/ })
    .waitFor();
  const href = new URL(await tile.getAttribute("href"), app);
  assert.equal(href.pathname, "/community");
  assert.equal(href.searchParams.get("sport"), "soccer");
  assert.ok(href.searchParams.get("post"));
  console.log("PASS 390px Chromium, stale price, props and Dealer research");
  await logout();
  await denied(await login(free));
  await logout();
  await login(member);
  phase = "relogin and withdrawal";
  await props
    .getByText("Sample Striker", { exact: true })
    .waitFor({ state: "attached" });
  writeFileSync("harness/withdraw", "ready");
  await until(() => existsSync("harness/withdrawn"));
  await page.reload();
  await props.getByText("Sample Winger").waitFor({ state: "attached" });
  assert.equal(
    await props.getByText("Sample Striker", { exact: true }).count(),
    0,
  );
  assert.equal(logins, 3);
  assert.equal(denials, 2);
  await logout();
  writeFileSync(
    "harness/receipt",
    "EPL395 AUTH=3 CHROMIUM=390 DENIALS=2 RESEARCH=OK WITHDRAWAL=OK SHARED=OK\n",
    { flag: "wx" },
  );
  console.log("PASS relogin, withdrawal and logout");
} catch (e) {
  // Avoid emitting request details, credentials, local storage or a rendered page.
  console.error(
    "FAIL",
    phase,
    e.name,
    e.code || "",
    e.stack
      ?.split("\n")
      .find((l) => l.includes("at ") && l.includes("check.mjs:"))
      ?.trim(),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  next.kill();
  proxy.close();
  proxy.closeAllConnections();
}
