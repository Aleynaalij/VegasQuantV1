// LAUNCH-HARDENING-02: old /<sport>/research links land on #<sport>-research. Player research mounts
// for members only, so a guest must find an honest members note there, not a fragment that points
// at nothing. Guest-only fixture against the local stub app (port 3100 in CI); never a deployed app.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const out = "artifacts/ui-smoke";
mkdirSync(out, { recursive: true });

// Synthetic desk pages: the stub serves no NHL or soccer page of its own.
const nhl = JSON.parse(readFileSync("tests/fixtures/sports/nhl/page.json", "utf8"));
const sportPage = { nhl, soccer: { version: 1, sport: "soccer", games: [], markets: [] } };

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }])
    for (const sport of ["nfl", "nhl", "soccer"]) {
      const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
      await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
      // The stub answers every visitor as a member; a guest is told no.
      await ctx.route("**/rest/v1/rpc/membership_status", (r) => r.fulfill({ json: { allowed: false, admin: false } }));
      await ctx.route("**/rest/v1/rpc/sports_home*", (r) => {
        const fixture = sportPage[r.request().postDataJSON()?.p_sport];
        return fixture ? r.fulfill({ json: { ...fixture, access: false } }) : r.continue();
      });
      // The NFL desk reads access from its desk payload.
      await ctx.route("**/rest/v1/rpc/desk_data_compact", async (r) => {
        const json = await (await r.fetch()).json();
        r.fulfill({ json: { ...json, access: { ...json.access, allowed: false, admin: false } } });
      });
      const page = await ctx.newPage();
      await page.goto(`${base}/${sport}/research?q=Sample`, { waitUntil: "domcontentloaded" });
      // Under streaming the server redirect finishes in the browser.
      await page.waitForURL((u) => u.pathname === `/${sport}`, { timeout: 20000 });
      const url = new URL(page.url());
      assert.equal(url.pathname, `/${sport}`, `${sport}: lands on its desk`);
      assert.equal(url.hash, `#${sport}-research`, `${sport}: keeps the research fragment`);
      const note = page.locator(`#${sport}-research`);
      await note.waitFor({ state: "visible", timeout: 20000 });
      assert.equal(await note.count(), 1, `${sport}: one target for the fragment`);
      await assert.doesNotReject(note.getByText("Player research is part of membership").waitFor());
      assert.equal(await note.getByRole("link", { name: "See membership" }).getAttribute("href"), "/membership");
      // The guest note replaces the research shell; it never loads member research.
      assert.equal(await page.getByText("Opening player research").count(), 0, `${sport}: no member research shell`);
      await page.waitForFunction((id) => {
        const r = document.getElementById(id)?.getBoundingClientRect();
        return !!r && r.top < innerHeight && r.bottom > 0;
      }, `${sport}-research`, { timeout: 10000 });
      await page.screenshot({ path: `${out}/research-members-note-${sport}-${viewport.width}.png` });
      await ctx.close();
      console.log(`ok ${sport} ${viewport.width}: guest lands on the members note`);
    }
  // Member control: the same old link still opens member player research, never the note.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
  const page = await ctx.newPage();
  await page.goto(`${base}/nfl/research?q=Sample`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((u) => u.pathname === "/nfl", { timeout: 20000 });
  // The framed desk shows research for the selected game; a fixture week with no games has none.
  const research = page.locator("#nfl-research.rd-embedded"), empty = page.getByText("No games scheduled this week.");
  await research.or(empty).first().waitFor({ state: "visible", timeout: 20000 });
  assert.equal(await page.locator(".research-members-note").count(), 0, "member: no members note");
  await ctx.close();
  console.log("ok nfl member: old link still opens player research");
} finally {
  await browser.close();
}
