import assert from "node:assert/strict";
import { test } from "node:test";
import {
  burgundyPublicEnabled,
  burgundyPresentationEnabled,
  designFixturesEnabled,
} from "../src/lib/burgundy-preview-policy";
import { createHomeReadGate } from "../src/lib/home3-read-gate";

const production = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  VQ_BURGUNDY_PUBLIC: "1",
};

test("public treatment is a default-off production-only flag, independent of viewer or old owner flag", () => {
  assert.equal(burgundyPresentationEnabled(production), true);
  for (const override of [
    { VQ_BURGUNDY_PUBLIC: undefined },
    { VQ_BURGUNDY_PUBLIC: "0", HOME2_PRODUCTION: "owners" },
    { VERCEL: undefined },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "atlas-private-access" },
    { VERCEL_TARGET_ENV: undefined },
    { VQ_STAGE_BUILD_PROFILE: "combined" },
    { VQ_COMBINED_STAGE_BUILD: "1" },
    { STAGING_DISCOVERY_ENABLED: "true" },
    { VQ_DESIGN_FIXTURES: "1" },
  ]) {
    assert.equal(burgundyPublicEnabled({ ...production, ...override }), false);
  }
});

test("a production build can never opt into fictional Home, player or lays fixtures", () => {
  assert.equal(designFixturesEnabled({ VQ_DESIGN_FIXTURES: "1" }), true);
  assert.equal(
    designFixturesEnabled({ ...production, VQ_DESIGN_FIXTURES: "1" }),
    false,
  );
  assert.equal(
    designFixturesEnabled({
      VERCEL_TARGET_ENV: "production",
      VQ_DESIGN_FIXTURES: "1",
    }),
    false,
  );
});

test("account switch discards an in-flight preview read, and unmount discards remaining reads", async () => {
  const gate = createHomeReadGate();
  const prior = gate.begin();
  assert.equal(prior(), true);
  const current = gate.begin();
  assert.equal(prior(), false);
  assert.equal(current(), true);
  gate.stop();
  assert.equal(current(), false);
});
