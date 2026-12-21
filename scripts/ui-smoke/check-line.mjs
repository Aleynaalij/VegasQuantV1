// Synthetic only. Run against scripts/ui-smoke/stub.mjs and a local build.
import assert from "node:assert/strict";
import { seedSchedule } from "./seed-schedule.mjs";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE,
});
const base = "http://127.0.0.1:3100";
const at = (h) => new Date(Date.now() + 3600000 * h).toISOString();
const game = {
  id: "00000000-0000-4000-8000-000000000083",
  slug: "test-away-home",
  away_team: "Away",
  home_team: "Home",
  provider_id: "123",
  status: "STATUS_SCHEDULED",
  tipoff: at(3),
  season_type: 2,
  season: 2027,
  tipoff_tbd: false,
};
const history = Array.from({ length: 6 }, (_, i) => ({
  ...game,
  id: "past" + i,
  tipoff: at(-48 * (i + 1)),
  status: "STATUS_FINAL",
  away_score: 85,
  home_score: 93,
  source: "https://www.espn.com/nba/game/_/gameId/123",
  updated_at: at(-45),
  nba_game_results: { recorded_at: at(-48 * (i + 1) + 3), nba_team_box: [] },
}));
await seedSchedule(game);
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(() =>
      sessionStorage.setItem("vq-prompt-shown", "fixture"),
    );
    page.setDefaultTimeout(6000);
    let allowed = false,
      fail = false,
      empty = false,
      ageHold = false,
      teaserReads = 0,
      privateReads = 0;
    await page.route("**/rest/v1/**", (r) => {
      const u = new URL(r.request().url()),
        path = u.pathname.split("/").at(-1);
      const send = (json) => r.fulfill({ json });
      if (path === "community_profiles")
        return send([
          { username: "FixtureMember", avatar: "ruby", visible: true },
        ]);
      if (path === "age_verification_status")
        return send({ required: true, verified: !ageHold });
      if (path === "nba_prop_teaser") {
        teaserReads++;
        return send(null);
      }
      if (path === "membership_status")
        return fail
          ? r.fulfill({ status: 403, json: { message: "denied" } })
          : send({ allowed });
      if (path === "nba_games")
        return send(
          u.searchParams.has("slug")
            ? game
            : empty
              ? []
              : u.searchParams.has("lt") ||
                  u.searchParams.get("tipoff")?.startsWith("lt.")
                ? history
                : [game],
        );
      if (path === "nba_result_progress")
        return send(history.map((g) => ({ game_id: g.id })));
      if (path === "nba_player_results")
        return send(
          history.map((g, i) => ({
            game_id: g.id,
            player: "Test Guard",
            athlete_id: "42",
            team: "Away",
            minutes: 30,
            points: i === 5 ? null : 20,
            played: true,
          })),
        );
      if (path === "nba_observations") privateReads++;
      return send([]);
    });
    const open = async (path) => {
      await page.goto(base + path);
      await page.waitForLoadState("networkidle");
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    };
    await open("/nba/research");
    await page
      .getByText(/Winning margin/)
      .first()
      .waitFor();
    assert.equal(privateReads, 0);
    await open("/nba/games/" + game.slug);
    await page
      .locator(".vq-answer")
      .getByText(/Previous road game/)
      .waitFor();
    await open("/nba/props");
    assert.equal(await page.locator(".vq-fields").count(), 0);
    assert.equal(privateReads, 0);
    await page.evaluate(() =>
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: "smoke",
          refresh_token: "smoke",
          token_type: "bearer",
          expires_in: 86400,
          expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: {
            id: "00000000-0000-4000-8000-000000000001",
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: { vq_welcome_version: 1 },
          },
        }),
      ),
    );
    await open("/nba/props");
    assert.ok(teaserReads > 0);
    assert.equal(privateReads, 0);
    assert.equal(await page.locator(".vq-fields").count(), 0);
    allowed = true;
    ageHold = true;
    await open("/nba/props");
    await page.locator(".age-access-gate").waitFor();
    assert.equal(privateReads, 0);
    ageHold = false;
    await open("/nba/props?game=" + game.id);
    await page.locator(".vq-fields select").selectOption({ index: 1 });
    await page.locator(".vq-fields input").fill("20");
    await page.getByText(/5 recorded games/).waitFor();
    assert.match(
      await page.locator(".vq-answer").innerText(),
      /Season baseline/,
    );
    if (process.env.UI_ARTIFACT_DIR)
      await page.locator(".vq-answer").screenshot({
        path: process.env.UI_ARTIFACT_DIR + "/" + width + "-points.png",
      });
    const url = page.url();
    assert.equal(new URL(url).searchParams.get("threshold"), "20");
    await page.reload();
    await page.getByText(/5 recorded games/).waitFor();
    await open("/nba/research");
    await page.goBack();
    await page.getByText(/5 recorded games/).waitFor();
    await page.goto(url);
    await page.getByText(/5 recorded games/).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    empty = true;
    await open("/nba/props");
    await page.getByText(/No upcoming game/).waitFor();
    await open("/nba/research");
    await page.getByText(/No eligible pregame prices/).waitFor();
    await page.getByText(/No verified final available/).waitFor();
    empty = false;
    await open("/nba/props?check=expired");
    await page.getByText(/no longer available/).waitFor();
    fail = true;
    await open("/nba/research");
    await page.getByText(/Research could not load/).waitFor();
    assert.equal(await page.locator(".vq-fields").count(), 0);
    console.log(
      width,
      "guest final, regular teaser, age gate, member baseline, shared URL, Back, reload, empty slate and failed access passed",
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
