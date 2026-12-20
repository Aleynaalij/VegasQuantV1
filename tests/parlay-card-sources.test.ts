import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import * as nodeModule from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ParlayCandidate } from "../src/components/parlay-card";

// Components import stylesheets; Node can't load CSS, so they load as empty modules here.
type Load = (
  url: string,
  context: object,
  next: (url: string, context: object) => unknown,
) => unknown;
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { load: Load }) => void;
};
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css"))
      return { format: "commonjs", source: "", shortCircuit: true };
    return next(url, context);
  },
});
const card = () => import("../src/components/parlay-card");

// The weekly parlays of Nov 1-29, 2026 were stored with source_observation_ids and no sources list;
// opening one in the feed crashed the card ("e.sources.map"). Synthetic fixture.
const candidate = {
  worth_a_dollar: true,
  name: "Fixture parlay",
  market: "Two-leg parlay",
  matchup: "Home Fixture v Away Fixture",
  why: "Fixture reasoning.",
  risk: "Fixture risk.",
  next: "",
  copy_text: "Fixture",
  gambly_url: "",
  parlay_legs: [
    {
      name: "Fixture One",
      market: "Over 0.5 goals",
      why: "One.",
      risk: "Risk one.",
    },
    {
      name: "Fixture Two",
      market: "Over 0.5 goals",
      why: "Two.",
      risk: "Risk two.",
    },
  ],
} as ParlayCandidate;

const render = async (c: ParlayCandidate) =>
  renderToStaticMarkup(
    createElement((await card()).default, {
      candidate: c,
      releaseId: "00000000-0000-4000-8000-000000000001",
      publishedAt: "2026-11-29T13:17:50Z",
      expiresAt: "2026-11-30T01:00:00Z",
    }),
  );

test("parlay card: a release without a sources list renders instead of crashing", async () => {
  const html = await render(candidate);
  assert.match(html, /Fixture One/);
  assert.doesNotMatch(html, /↗<\/a>/);
});

test("D15: a non-sleeper ticket never inherits a Week 6 matchup", async () => {
  const html = await render({ ...candidate, worth_a_dollar: false });
  assert.doesNotMatch(html, /sea-den-2026-2-6|Latest matchup analysis/);
});

test("parlay card: listed sources still render", async () => {
  const html = await render({
    ...candidate,
    sources: [{ label: "Fixture source", url: "https://example.test/source" }],
  });
  assert.match(html, /Fixture source ↗/);
});
