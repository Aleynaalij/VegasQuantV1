// Synthetic source snapshots only. No requests are sent to real providers or Gambly.
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const base = process.env.UI_SMOKE_URL || "http://127.0.0.1:3100";
const uid = "00000000-0000-0000-0000-000000000001";
const nflId = "00000000-0000-0000-0000-000000000002";
const nhlId = "00000000-0000-0000-0000-000000000003";
const date = (m) => new Date(Date.now() + 60_000 * m).toISOString();
const captured = date(-5),
  tipoff = date(80),
  expiry = date(20);
const source = { url: "https://fixture.example/book" };
const game = {
  id: nflId,
  home_team: "Football Home",
  away_team: "Football Away",
  kickoff: tipoff,
};
const nfl = {
  id: "obs",
  game_id: nflId,
  provider: "The Odds API props",
  source: source.url,
  observed_at: captured,
  recorded_at: captured,
  payload: {
    book: "FanDuel",
    market: "player_pass_yds",
    outcomes: [
      {
        name: "Over",
        description: "Fixture Quarterback",
        point: 210.5,
        price: -110,
      },
      {
        name: "Under",
        description: "Fixture Quarterback",
        point: 210.5,
        price: -105,
      },
    ],
  },
};
const hockey = (withLines) => ({
  version: 1,
  sport: "nhl",
  access: true,
  games: [
    {
      id: nhlId,
      sport: "nhl",
      home: { name: "Hockey Home" },
      away: { name: "Hockey Away" },
      status: "STATUS_SCHEDULED",
      completed: false,
      start_time_tbd: false,
      start_time: tipoff,
    },
  ],
  markets: withLines
    ? ["Over", "Under"].map((direction) => ({
        id: direction,
        game_id: nhlId,
        sport: "nhl",
        book: "FanDuel",
        market: "player_goals",
        period: "full_game",
        player: "Fixture Skater",
        athlete_id: null,
        line: 0.5,
        odds: -110,
        direction,
        observed_at: captured,
        expires_at: expiry,
        settlement: "skater_stats_excluding_shootout",
        source,
      }))
    : [],
});
try {
  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    await ctx.addInitScript((id) => {
      sessionStorage.setItem("vq-prompt-shown", "fixture");
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: "smoke",
          refresh_token: "smoke",
          token_type: "bearer",
          expires_in: 86400,
          expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: {
            id,
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: { vq_welcome_version: 1 },
          },
        }),
      );
    }, uid);
    let saved,
      latestNhl = true;
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname !== "127.0.0.1") return route.abort();
      if (
        !u.pathname.startsWith("/rest/v1/") &&
        !u.pathname.startsWith("/auth/v1/")
      )
        return route.continue();
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204 });
      let value = [];
      if (u.pathname.endsWith("/membership_status"))
        value = { allowed: true, admin: false };
      else if (u.pathname.endsWith("/age_verification_status"))
        value = { required: true, verified: true };
      else if (u.pathname.endsWith("/community_profiles"))
        value = [
          {
            user_id: uid,
            username: "FixtureMember",
            avatar: "https://fixture.example/avatar.png",
            visible: true,
          },
        ];
      else if (u.pathname.endsWith("/sports_home")) value = hockey(latestNhl);
      else if (u.pathname.endsWith("/games")) value = [game];
      else if (u.pathname.endsWith("/source_observations")) value = [nfl];
      else if (u.pathname.endsWith("/create_member_prop_lay")) {
        saved = route.request().postDataJSON();
        value = uid;
      }
      return route.fulfill({ json: value });
    });
    const p = await ctx.newPage();
    await p.goto(base + "/parlays?sport=nfl", {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await p.getByRole("button", { name: /Fixture Quarterback over/ }).click();
    const group = p.getByRole("group", { name: "Choose a sport" });
    await group.getByRole("button", { name: "NHL", exact: true }).click();
    await p.getByRole("button", { name: /Fixture Skater under/ }).click();
    await p.getByRole("button", { name: /2 legs on your slip/ }).click();
    const slip = p.getByRole("dialog", { name: "Your slip" });
    await slip.getByRole("button", { name: /Save lay/i }).click();
    await slip.getByText("Saved to My saved lays.").waitFor();
    assert.deepEqual(
      saved.p_legs.map(({ sport, market, side }) => [sport, market, side]),
      [
        ["nfl", "player_pass_yds", "over"],
        ["nhl", "player_goals", "under"],
      ],
    );
    assert.ok(saved.p_legs.every((l) => !("price" in l)));
    await slip.getByRole("button", { name: /Open in Gambly/ }).click();
    const exportDialog = p.getByRole("dialog", {
      name: "Copy here. Paste in Gambly.",
    });
    await exportDialog
      .getByRole("checkbox", { name: /confirm I am 21/ })
      .waitFor();
    assert.equal(
      await exportDialog.getByRole("link", { name: /Open Gambly/ }).count(),
      0,
    );
    await exportDialog
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await slip.getByRole("button", { name: "Done", exact: true }).click();
    latestNhl = false;
    await p.goto(base + "/parlays?sport=nhl", {
      waitUntil: "domcontentloaded",
    });
    await p
      .getByText("No current NHL player lines are available.", { exact: false })
      .waitFor();
    await p.getByRole("button", { name: /2 legs on your slip/ }).waitFor();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await ctx.close();
    console.log(
      `${width}px: mixed slip, Save payload, 21+ Gambly prompt, sport switching and empty NHL slate passed`,
    );
  }
} finally {
  await browser.close();
}
