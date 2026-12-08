import assert from "node:assert/strict";
import { test } from "node:test";
import { burgundyPreviewEnabled, localBurgundyPreviewEnabled } from "../src/lib/burgundy-preview-policy";
import { STAGE_SUPABASE_URL } from "../src/lib/private-access-stage-config";

test("Local Burgundy review is opt-in and unavailable in hosted dev or production", () => {
  assert.equal(burgundyPreviewEnabled({ NODE_ENV: "development" }), false);
  assert.equal(
    burgundyPreviewEnabled({
      NODE_ENV: "development",
      VQ_BURGUNDY_PREVIEW: "1",
    }),
    true,
  );
  for (const environment of [
    { NODE_ENV: "production" },
    { NODE_ENV: "test" },
    { NODE_ENV: "development", VERCEL: "1" },
    { NODE_ENV: "development", VERCEL_ENV: "preview" },
  ]) {
    assert.equal(
      burgundyPreviewEnabled({
        ...environment,
        VQ_BURGUNDY_PREVIEW: "1",
      } as NodeJS.ProcessEnv),
      false,
    );
  }
});

test("a Home player link preserves the exact game and market without adding a leg", async () => {
  const { burgundyPropHref } = await import("../src/lib/burgundy-preview");
  const href = new URL(
    burgundyPropHref("A.J. O'Neal Jr.", "game-123", "player_rebounds"),
    "https://example.invalid",
  );
  assert.equal(href.pathname, "/parlays");
  assert.deepEqual(
    [...href.searchParams],
    [
      ["q", "A.J. O'Neal Jr."],
      ["game", "game-123"],
      ["stat", "reb"],
    ],
  );
  assert.equal(href.hash, "");
});

test("only a recent timestamp can create a live Home score hero", async () => {
  const { recentBurgundyScore } = await import("../src/lib/burgundy-preview");
  assert.equal(recentBurgundyScore(undefined, 200_000), false);
  assert.equal(recentBurgundyScore(200_001, 200_000), false);
  assert.equal(recentBurgundyScore(50_000, 200_000), true);
  assert.equal(recentBurgundyScore(49_999, 200_000), false);
});

test("hosted Burgundy requires a valid combined Atlas configuration and rolls back by default", () => {
  const stage = {
    NODE_ENV: "production",
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_TARGET_ENV: "atlas-private-access",
    VERCEL_URL: "local-review-example.vercel.app",
    VQ_STAGE_BUILD_PROFILE: "combined",
    VQ_PRIVATE_ACCESS_PROJECT_REF: "caynldluziwrzmvuslzg",
    NEXT_PUBLIC_SUPABASE_URL: STAGE_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_fixture",
    BILLING_ENABLED: "false",
    LIVE_SCORES_DISABLED: "1",
    AGE_VERIFICATION_ENABLED: "false",
    VQ_PUBLICATION_PREVIEW_LIVE_ENABLED: "false",
    STAGING_DISCOVERY_PROJECT: "caynldluziwrzmvuslzg",
    STAGING_DISCOVERY_FIXTURES: "false",
    VQ_STAGE_RESEARCH_CONTRACT: "vq-stage-session-v1",
    STAGING_DISCOVERY_LINKED_PUBLICATIONS: "false",
    STAGING_DISCOVERY_ENABLED: "true",
    CONSUMER_UI_ENABLED: "true",
    VQ_BURGUNDY_STAGE: "1",
  };
  assert.equal(burgundyPreviewEnabled(stage), true);
  assert.equal(localBurgundyPreviewEnabled(stage), false);
  for (const override of [
    { VQ_BURGUNDY_STAGE: undefined },
    { VQ_BURGUNDY_STAGE: "0" },
    { NODE_ENV: "development", VQ_BURGUNDY_PREVIEW: "1" },
    { VERCEL_ENV: "production" },
    { VERCEL_TARGET_ENV: "preview" },
    { VQ_STAGE_BUILD_PROFILE: "gate" },
    { STAGING_DISCOVERY_ENABLED: "false" },
    { VQ_DESIGN_FIXTURES: "1" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined },
    { NEXT_PUBLIC_SUPABASE_URL: "https://wrong-project.supabase.co" },
    { LIVE_SCORES_DISABLED: "0" },
    { STRIPE_SECRET_KEY: "dummy-only" },
  ]) {
    assert.equal(burgundyPreviewEnabled({ ...stage, ...override }), false, JSON.stringify(override));
  }
});
