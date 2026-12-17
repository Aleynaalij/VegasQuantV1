import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const app = "http://127.0.0.1:3129";
const auth = "http://127.0.0.1:54329";

export async function exercise(owner) {
  const directory = await mkdtemp(join(tmpdir(), "night-ui-"));
  const browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_EXECUTABLE ||
      ["/usr/lib/chromium/chromium", "/usr/bin/google-chrome"].find((path) =>
        existsSync(path),
      ),
    args: [
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  try {
    const context = await browser.newContext({
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== "127.0.0.1" || url.protocol !== "http:")
        return route.abort();
      if (
        url.origin === app &&
        url.pathname.startsWith("/api/") &&
        !["/api/billing/quote", "/api/operations"].includes(url.pathname)
      )
        return route.abort();
      return route.continue();
    });
    await context.routeWebSocket("**/*", (socket) => {
      if (new URL(socket.url()).origin === "ws://127.0.0.1:3129")
        socket.connectToServer();
      else void socket.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    const hydrated = page.waitForResponse(app + "/api/billing/quote");
    await page.goto(app + "/membership", { waitUntil: "domcontentloaded" });
    await hydrated;
    const form = page.locator("form.member-form");
    await form.locator('[name="email"]').fill(owner.email);
    await form.locator('[name="password"]').fill(owner.password);
    const login = page.waitForResponse(
      (response) =>
        response.url().startsWith(auth + "/auth/v1/token?") &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Sign in", exact: true }).click();
    const session = await login;
    assert.equal(session.ok(), true, "Synthetic password login failed");
    const id = (await session.json()).user.id;
    await page.waitForURL(app + "/");
    // Remember only optional device prompts. The application persists its own session.
    await page.evaluate((uid) => {
      localStorage.setItem("vq-app-refresh:" + uid, "gold-2026-10-22-v2");
      for (const key of ["vq-phone-later:", "vq-push-prompt:"])
        localStorage.setItem(key + uid, String(Date.now() + 3600000));
    }, id);
    await page.goto(app + "/membership", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: "Continue with authenticator" })
      .click();
    const code = page.getByLabel("Authenticator code");
    await code.waitFor();
    await code.fill(owner.code());
    const verified = page.waitForResponse(
      (response) =>
        response.url().startsWith(auth + "/auth/v1/factors/") &&
        response.url().endsWith("/verify") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Verify & open board" }).click();
    assert.equal((await verified).ok(), true, "Synthetic MFA failed");
    await code.waitFor({ state: "hidden" });
    await page.goto(app + "/admin/operations", {
      waitUntil: "domcontentloaded",
    });
    const panel = page.locator('section[aria-label="Night Shift"]');
    await panel.waitFor();
    async function check(width, height, label) {
      await page.setViewportSize({ width, height });
      await panel.scrollIntoViewIfNeeded();
      await panel.screenshot({
        path: join(directory, label + ".png"),
        animations: "disabled",
      });
      const fits = await panel.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.left >= -1 &&
          rect.right <= innerWidth + 1 &&
          el.scrollWidth <= el.clientWidth + 1
        );
      });
      assert.ok(fits, "Night Shift overflow at " + width + "px");
    }
    const button = (name) => panel.getByRole("button", { name, exact: true });
    await button("Approve").waitFor();
    await panel
      .locator("p")
      .filter({ hasText: /12-07 pending/ })
      .waitFor();
    const archive = panel.getByRole("region", {
      name: "Historical Dealer evidence",
    });
    assert.equal(await archive.getByRole("button").count(), 0);
    await archive.getByRole("link", { name: "nba-threes:2026-11-12" }).click();
    await archive.getByText(/Journal · WAITING/).waitFor();
    await archive.getByRole("link", { name: "nba-threes:2026-11-22" }).click();
    await archive.getByText(/Attempt 472167 · failed/).waitFor();
    await archive.getByText(/Attempt 472442 · failed/).waitFor();
    await archive.getByText(/At deadline · unknown/).waitFor();
    await archive
      .locator("p")
      .filter({ hasText: /late card verified · deadline absence unverified/ })
      .waitFor();
    await check(1440, 960, "desktop");
    await archive.screenshot({ path: join(directory, "evidence-desktop.png") });
    await check(390, 844, "mobile");
    // Keep the fixed navigation outside the full-height evidence capture.
    await page.setViewportSize({ width: 390, height: 1600 });
    await archive.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await archive.screenshot({ path: join(directory, "evidence-mobile.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [action, result] of [
      ["Approve", "Approved"],
      ["Expire", "Expired"],
      ["Resubmit", "Review · confirm"],
      ["Approve", "Approved"],
      ["Apply", "Applied"],
      ["Replay", "Next run complete"],
      ["Rollback", "Rolled back"],
    ]) {
      await button(action).evaluate((el) =>
        el.scrollIntoView({ block: "center" }),
      );
      await button(action).click();
      await panel.getByText(result, { exact: false }).first().waitFor();
      if (action === "Replay")
        await panel
          .locator("p")
          .filter({ hasText: /12-07 missing/ })
          .waitFor();
      if (action === "Apply") await check(1440, 960, "applied");
    }
    await check(390, 844, "rollback");
    console.log("Night Shift browser passed, screenshots in", directory);
  } finally {
    await browser.close();
  }
}
