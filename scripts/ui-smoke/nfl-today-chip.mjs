// L5 + TODAY (Elo, Dec 27): each selected-game prop row keeps its L5 gauge and gets a TODAY chip.
// No member TODAY read is live yet, so every row reads Unverified, with its reason, gaps and quote
// time in the row details, and the action buttons are unchanged. Two markets for the same player
// stay separate rows. Synthetic fixtures against the local stub app only.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
assert.equal(new URL(base).hostname, "127.0.0.1", "Run only against the local fixture app");
const out = "artifacts/ui-smoke";
mkdirSync(out, { recursive: true });

const kickoff = "2026-12-27T18:00:00Z";
const at = new Date(Date.parse(kickoff) - 2 * 3600000);
const release = "11111111-1111-4111-8111-111111111111";
const game = {
  id: "61540d6c-f8d0-4e74-9286-4c83b9e2d501", slug: "cle-bal-today-fixture", season: 2026, week: 16,
  kickoff, venue: "Sample Stadium", roof: "Outdoor", slot: "Sunday", created_at: kickoff,
  away_team: "Cleveland Browns", home_team: "Baltimore Ravens",
};
const leg = (index, name, market, odds) => ({
  leg_key: `candidate:${release}:${index}`, release_id: release, leg_index: index, odds,
  name, market, game_id: game.id, kind: "RESEARCH", quote: `FanDuel ${odds}`,
  quote_observed_at: new Date(at.getTime() - 10 * 60000).toISOString(),
  expires_at: kickoff, result: null, copy_text: `${name} ${market}`, gambly_url: "https://example.com/synthetic",
  why: "Synthetic fixture", risk: "Synthetic fixture",
});
const legs = [
  leg(1, "Sample Receiver", "Full game · 5+ receptions", -200),
  leg(2, "Sample Receiver", "Full game · 40+ receiving yards", -150),
  // A quote older than 8 hours: the row shows "RECHECK · Stale quote" beside the gauge (Mike, Dec 27).
  { ...leg(3, "Sample Back", "Full game · 20+ rushing yards", -130), quote_observed_at: new Date(at.getTime() - 9 * 3600000).toISOString() },
];
const member = () => {
  sessionStorage.setItem("vq-prompt-shown", "fixture");
  localStorage.setItem("sb-127-auth-token", JSON.stringify({
    access_token: "smoke", refresh_token: "smoke", token_type: "bearer", expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated",
      app_metadata: {}, user_metadata: { vq_welcome_version: 1 } },
  }));
};

const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
try {
  for (const width of [390, 1440]) {
    for (const signedIn of [true, false]) {
      const who = `${width} ${signedIn ? "member" : "guest"}`;
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
      if (signedIn) await ctx.addInitScript(member);
      else await ctx.addInitScript(() => sessionStorage.setItem("vq-prompt-shown", "fixture"));
      const page = await ctx.newPage();
      await page.clock.setFixedTime(at);
      let todayReads = 0;
      page.on("request", (r) => { if (/member_nfl_today_context/.test(r.url())) todayReads++; });
      await page.route("**/rest/v1/rpc/desk_data*", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), games: [game] } });
      });
      await page.route("**/rest/v1/published_legs*", (route) => {
        const u = new URL(route.request().url());
        // The selected-game read must ask for the exact identity columns.
        if ((u.searchParams.get("select") || "").includes("quote_observed_at")) {
          for (const c of ["release_id", "leg_index", "odds"])
            assert.ok(u.searchParams.get("select").split(",").includes(c), `${who}: select includes ${c}`);
          return route.fulfill({ json: legs });
        }
        return route.continue();
      });
      await page.goto(`${base}/nfl?tab=games&game=${game.slug}`, { waitUntil: "domcontentloaded" });

      if (!signedIn) {
        await page.waitForTimeout(6000);
        assert.equal(await page.locator(".vq-tday-chip").count(), 0, `${who}: no TODAY chips without a member session`);
        assert.equal(todayReads, 0, `${who}: no TODAY read`);
        console.log(`ok NFL TODAY @${who}: no chips or reads signed out`);
        await ctx.close();
        continue;
      }

      const rows = page.locator("article.vq-prop");
      await rows.first().waitFor({ timeout: 20000 });
      assert.equal(await rows.count(), 3, `${who}: three exact rows, same player's markets kept apart`);
      for (let i = 0; i < 3; i++) {
        const row = rows.nth(i);
        assert.equal((await row.locator(".vq-tday-chip").innerText()).trim(), "Today · Unverified", `${who}: row ${i + 1} chip`);
        assert.equal(await row.locator(".vq-prop-row > *").nth(2).isVisible(), true, `${who}: L5 gauge still shown`);
        assert.match(await row.locator(".vq-prop-row").getAttribute("aria-label"), /, today unverified\. Show details$/, `${who}: row ${i + 1} label`);
        const chip = await row.locator(".vq-tday-chip").boundingBox();
        const box = await row.boundingBox();
        assert.ok(chip.x >= box.x && chip.x + chip.width <= box.x + box.width + 0.5, `${who}: chip not clipped`);
        // Nothing in the name column (name, RECHECK note, chip) runs into the L5 gauge or is cut off.
        const fit = await row.evaluate((r) => {
          const gauge = r.querySelector(".vq-prop-row > *:nth-child(3)").getBoundingClientRect().left;
          return [...r.querySelectorAll(".vq-prop-name > *")].map((e) => ({
            text: e.textContent, right: e.getBoundingClientRect().right, gauge, cut: e.scrollWidth > e.clientWidth + 1,
          }));
        });
        for (const f of fit) {
          assert.ok(f.right <= f.gauge + 0.5, `${who}: "${f.text}" overlaps the L5 gauge (${f.right} > ${f.gauge})`);
          assert.equal(f.cut, false, `${who}: "${f.text}" is cut off`);
        }
      }
      // RECHECK shows only where the props sit inside the selected-game card (the framed NFL desk,
      // run with NFL_WEATHER_SMOKE=1 in CI); the classic list never shows it.
      if (process.env.NFL_WEATHER_SMOKE === "1")
        assert.equal(await rows.filter({ hasText: "RECHECK · Stale quote" }).count(), 1, `${who}: stale row shows RECHECK`);
      const text = await rows.first().innerText();
      // The only percent on the row is the existing L5 gauge; TODAY adds none, and no approval.
      assert.equal((text.match(/\d+%/g) || []).length, (await rows.first().locator(".vq-prop-row > *").nth(2).innerText()).match(/\d+%/g)?.length ?? 0, `${who}: TODAY adds no percent`);
      assert.doesNotMatch(text, /Oddsmaker|approved/i, `${who}: no approval on the row`);

      await rows.first().locator(".vq-prop-row").click();
      const details = rows.first().locator(".vq-tday-detail");
      await details.waitFor();
      await details.locator("summary").click();
      const d = (await details.innerText()).replace(/\s+/g, " ");
      assert.match(d, /Today · Unverified/, `${who}: details status`);
      assert.match(d, /Not yet verified: /, `${who}: gaps named`);
      assert.match(d, /Quote time |No verified quote time/, `${who}: quote time labelled as quote time`);
      assert.match(d, /Neither is an Oddsmaker verdict or a reason to add a leg\./, `${who}: TODAY kept apart from actions`);
      assert.equal(todayReads, 0, `${who}: the proposed member read is never called`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${who}: no overflow`);
      await rows.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${out}/nfl-today-${width}.png` });
      console.log(`ok NFL TODAY @${who}: L5 kept, chip on each exact row, details with reason/gaps/quote time, no read`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
