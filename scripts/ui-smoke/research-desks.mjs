// Run with the local UI smoke stub and a build pointed at 127.0.0.1:54321.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1");
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE,
});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(6000);
    const failures = [];
    page.on("pageerror", (e) => failures.push(e.message));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).hostname === "127.0.0.1"
        ? route.continue()
        : route.abort(),
    );
    async function open(path) {
      const response = await page.goto(base + path);
      assert.equal(response.status(), 200, path);
      await page.locator("main").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
    }
    async function check(path) {
      const size = await page.evaluate(() => {
        const roots = [document.documentElement, document.body];
        const previous = roots.map((e) => e.style.overflowX);
        roots.forEach((e) => (e.style.overflowX = "visible"));
        const w = document.documentElement.scrollWidth;
        roots.forEach((e, i) => (e.style.overflowX = previous[i]));
        return w;
      });
      assert.ok(size <= width, path + " overflows " + width + " at " + size);
      console.log("PASS", width, path);
    }
    // Research lives on each desk now; NBA's is the only one guests see
    // (sign-in prompt and finals preview). nfl-game.mjs covers the member path.
    for (const sport of ["nba"]) {
      const path =
        "/" +
        sport +
        "/research?sport=" +
        sport +
        "&market=PTS&team=BOS&sort=line&split=l5&q=test";
      await open(path);
      const desk = page.locator("#" + sport + "-research");
      const input = desk.getByRole("searchbox");
      assert.equal(await input.inputValue(), "test");
      await input.fill("");
      await page.waitForURL((url) => !url.searchParams.has("r.q"));
      await input.pressSequentially("player");
      await page.waitForFunction(
        () => new URL(location.href).searchParams.get("r.q") === "player",
      );
      assert.equal(new URL(page.url()).searchParams.get("r.q"), "player");
      // The Prop Finder board keeps its own search: research typing stays out of it.
      assert.equal(new URL(page.url()).searchParams.get("q"), null);
      const sort = desk.getByLabel("Sort", { exact: true });
      await sort.selectOption("book");
      await page.waitForURL((url) => url.searchParams.get("r.sort") === "book");
      // The board on the same page syncs its own "sort"; research's must survive it.
      await page.waitForTimeout(500);
      assert.equal(await sort.inputValue(), "book");
      assert.equal(new URL(page.url()).searchParams.get("r.sort"), "book");
      await page.goBack();
      await page.waitForURL((url) => url.searchParams.get("r.sort") === "line");
      await page.reload();
      assert.equal(await input.inputValue(), "player");
      for (const [name, value] of Object.entries({
        market: "PTS",
        team: "BOS",
        split: "l5",
        sort: "line",
      }))
        assert.equal(new URL(page.url()).searchParams.get("r." + name), value);
      assert.equal(await sort.inputValue(), "line");
      // The section streams in after the desk; wait until its strip has laid out.
      const height = await page
        .waitForFunction(
          (id) => {
            const h = document.querySelector(id + " .rd-strip")?.offsetHeight;
            return h ? h : false;
          },
          "#" + sport + "-research",
        )
        .then((h) => h.jsonValue());
      assert.ok(height >= 44 && height <= 48, String(height));
      await check(path);
      if (process.env.UI_ARTIFACT_DIR)
        await page.screenshot({
          path:
            process.env.UI_ARTIFACT_DIR + "/" + width + "-" + sport + ".png",
        });
    }
    for (const path of [
      "/",
      "/parlays?sport=soccer",
      "/boxing",
      "/nba/records",
      "/nhl/records",
      "/ncaab/records",
      "/support",
      "/support/report",
      "/account",
      "/vegas-fear",
    ]) {
      await open(path);
      if (path.startsWith("/parlays")) {
        await page.reload();
        assert.match(
          await page.locator(".builder-sports [aria-pressed=true]").innerText(),
          /soccer/i,
        );
        assert.equal(new URL(page.url()).searchParams.get("sport"), "soccer");
      }
      if (path === "/support/report")
        await page
          .getByText(/Reports do not send email/)
          .first()
          .waitFor();
      if (path === "/vegas-fear" && width === 390) {
        const nav = page.locator(".mobile-nav").first();
        assert.equal(
          await nav.evaluate((e) => getComputedStyle(e).position),
          "fixed",
        );
      }
      await check(path);
    }
    assert.deepEqual(failures, []);
    await page.close();
  }
} finally {
  await browser.close();
}
