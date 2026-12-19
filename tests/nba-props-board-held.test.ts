import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildPropRows } from "../src/lib/nba-props";
import { seasonLines, type BoxRow } from "../src/lib/nba-research-tab";

// The board imports its stylesheets; Node cannot load CSS, so they load as empty modules here.
// registerHooks is in Node 22.15+ but not in this repo's @types/node yet.
type Load = (url: string, context: object, next: (url: string, context: object) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: { load: Load }) => void;
};
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css")) return { format: "commonjs", source: "", shortCircuit: true };
    return next(url, context);
  },
});
const components = async () => ({
  PropRowItem: (await import("../src/components/nba-props-board")).PropRowItem,
  NbaPropCard: (await import("../src/components/nba-prop-card")).default,
});

const NOW = Date.parse("2026-11-18T16:00:00Z");
const FRESH = "2026-11-18T15:50:00Z";
const box = (id: string, player: string, team: string, pts: number[]): BoxRow[] =>
  pts.map((p, i) => ({
    athlete_id: id,
    player,
    team,
    played: true,
    minutes: 32,
    points: p,
    rebounds: 5,
    assists: 3,
    position: "G",
    tipoff: new Date(Date.UTC(2026, 10, 16 - i * 2, 0)).toISOString(),
    opponent_abbr: "BOS",
    home: i % 2 === 0,
  }));
const trend = (id: string, player: string, team: string, line: number) => ({
  athlete_id: id,
  player,
  team,
  market: "player_points" as const,
  line,
  over: -110,
  under: -110,
  observedAt: FRESH,
  gp: 10,
  seasonAvg: 0,
  lastN: 5,
  lastHits: 0,
  seasonHits: 0,
  gap: 0,
});
function heldFixture() {
  const slate = {
    games: [
      {
        id: "g1",
        away_team: "Orlando Magic",
        home_team: "Philadelphia 76ers",
        away_abbreviation: "ORL",
        home_abbreviation: "PHI",
        tipoff: "2026-11-19T00:00:00Z",
      },
    ],
    lines: seasonLines([
      ...box("1", "Tyrese Maxey", "Philadelphia 76ers", [30, 31, 28, 29, 27, 26, 30, 25, 33, 31]),
      ...box("2", "Paolo Banchero", "Orlando Magic", [22, 25, 27, 20, 24, 26, 23, 21, 28, 25]),
    ]),
    defense: [],
    trends: new Map([
      [
        "g1",
        [
          trend("1", "Tyrese Maxey", "Philadelphia 76ers", 24.5),
          trend("2", "Paolo Banchero", "Orlando Magic", 23.5),
        ],
      ],
    ]),
    quotes: new Map(),
  };
  const scratch = {
    player: "Joel Embiid",
    team: "Philadelphia 76ers",
    status: "Day-To-Day",
    pulledAt: FRESH,
  };
  return { slate, now: NOW, scratch };
}

// Mike's review on #329: while the lineup-news hold is on, the row shows no projection number
// (it assumed a teammate who is likely out), keeps the hold label and the L10 record; an
// unaffected row still shows its projection.
const score = (html: string) => {
  const m = html.match(/<span class="pf-score[^"]*"><b>([^<]*)<\/b><small>([^<]*)<\/small>/);
  assert.ok(m, "row has a score cell");
  return { value: m[1], label: m[2] };
};

test("a held row hides the projection number; an unaffected row still shows it", async () => {
  const { PropRowItem } = await components();
  const { slate, now, scratch } = heldFixture();
  const rows = buildPropRows(
    { ...slate, scratches: new Map([["g1", [scratch]]]) },
    now,
  );
  const held = rows.find((r) => r.lateNews.length)!;
  const free = rows.find((r) => !r.lateNews.length && r.estimate)!;
  assert.ok(held?.estimate, "the held row still has a computed projection to hide");
  assert.ok(free, "fixture has an unaffected row");

  const heldHtml = renderToStaticMarkup(
    createElement(PropRowItem, { r: held, onOpen: () => {} }),
  );
  const heldScore = score(heldHtml);
  assert.equal(heldScore.value, "—");
  assert.equal(heldScore.label, "proj. held · lineup news");
  assert.ok(!heldHtml.includes(`>${held.estimate!.projection}<`));
  assert.match(heldHtml, /lineup news: \w+ props pulled/);
  if (held.l10) {
    assert.ok(heldHtml.includes(`>${held.l10.hits}/${held.l10.n}<`) ||
      heldHtml.includes(`>${held.l10.n - held.l10.hits}/${held.l10.n}<`),
      "the L10 record stays in its own column");
  }

  const freeScore = score(
    renderToStaticMarkup(createElement(PropRowItem, { r: free, onOpen: () => {} })),
  );
  assert.equal(freeScore.value, String(free.estimate!.projection));
  assert.doesNotMatch(freeScore.label, /held/);
});

test("the detail card opened from a held row hides the projection too", async () => {
  const { NbaPropCard } = await components();
  const { slate, now, scratch } = heldFixture();
  const held = buildPropRows(
    { ...slate, scratches: new Map([["g1", [scratch]]]) },
    now,
  ).find((r) => r.lateNews.length)!;
  const card = (h: boolean) =>
    renderToStaticMarkup(
      createElement(NbaPropCard, {
        held: h,
        trend: held.trend,
        player: held.player,
        defense: slate.defense,
        tonight: {
          tipoff: held.game.tipoff,
          home: held.home,
          opponent: held.opponent,
          defense: held.defense,
        },
      }),
    );
  const rate = (html: string) =>
    html.match(/<div class="npc-rate"><b>([^<]*)<\/b><small>([^<]*)</)!;
  const heldRate = rate(card(true));
  assert.equal(heldRate[1], "—");
  assert.equal(heldRate[2], "projection held · lineup news");
  assert.notEqual(rate(card(false))[1], "—");
});

test("a row whose minutes rose for tonight's absences says so", async () => {
  const { PropRowItem } = await components();
  const { slate, now } = heldFixture();
  const row = buildPropRows(slate, now).find((r) => r.estimate)!;
  const html = renderToStaticMarkup(
    createElement(PropRowItem, {
      r: { ...row, availability: { base: 18, minutes: 26.4, out: ["Joel Embiid", "Tyrese Maxey"] } },
      onOpen: () => {},
    }),
  );
  assert.match(html, /\+8\.4 min · Embiid, Maxey out/);
  // Under a minute of change: no note.
  const quiet = renderToStaticMarkup(
    createElement(PropRowItem, {
      r: { ...row, availability: { base: 18, minutes: 18.5, out: ["Joel Embiid"] } },
      onOpen: () => {},
    }),
  );
  assert.doesNotMatch(quiet, /min · /);
});

test("unconfirmed matchup keeps points neutral instead of substituting the last ten", async () => {
  const { PropRowItem } = await components();
  const { slate, now } = heldFixture();
  const trends = slate.trends.get("g1")!;
  const [points, rebounds] = buildPropRows({
    ...slate,
    lines: slate.lines.map((line) => ({ ...line, team: "Previous Team" })),
    pointsDefense: new Map(),
    trends: new Map([["g1", [trends[0], { ...trends[0], market: "player_rebounds" }]]]),
  }, now);
  assert.equal(points.pointsDefenseEnabled, true);
  assert.equal(points.pointsContext, undefined);
  assert.equal(points.estimate, null);
  assert.equal(points.l10?.hits, 10);
  assert.equal(rebounds.pointsDefenseEnabled, false);
  assert.ok(rebounds.estimate);
  const { slipLeg } = await import("../src/components/nba-props-board");
  assert.equal(slipLeg(points), null);
  const selected = slipLeg(points, "under");
  assert.equal(selected?.side, "under");
  assert.ok(slipLeg(rebounds));
  const html = (side?: "under") => renderToStaticMarkup(createElement(PropRowItem, {
    r: points,
    onOpen: () => {},
    add: { on: !!side, selected: side, toggle: () => {} },
  }));
  assert.match(html(), /Choose side for Tyrese Maxey/);
  assert.match(html(), /10\/10 historical overs/);
  assert.match(html("under"), /Remove Tyrese Maxey under/);
});
