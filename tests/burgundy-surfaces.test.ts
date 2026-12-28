import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { burgundyDesks } from "../src/components/burgundy-desk-index";

const fromRepo = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("five opt-in desk indexes preserve real destinations without linking into staff tools", () => {
  assert.deepEqual(Object.keys(burgundyDesks), [
    "nfl",
    "nba",
    "nhl",
    "ncaab",
    "soccer",
  ]);
  const inventory = fromRepo("docs/design/burgundy/route-inventory.csv");
  for (const [sport, desk] of Object.entries(burgundyDesks)) {
    assert.match(
      fromRepo(`src/app/${sport}/page.tsx`),
      /burgundyPresentationEnabled\(\)/,
    );
    for (const [, href] of desk.links) {
      assert.doesNotMatch(href, /^(?:\/admin|\/staging|https?:)/);
      if (href.startsWith("/")) {
        const pathname = new URL(href, "https://example.invalid").pathname;
        assert.ok(
          inventory.split("\n").some((r) => r.startsWith(pathname + ",")),
          href,
        );
      }
    }
  }
  assert.match(fromRepo("src/components/nba-desk.tsx"), /id="nba-slate"/);
  assert.match(
    fromRepo("src/components/sport/sport-slate.tsx"),
    /id="sport-games"/,
  );
  assert.match(
    fromRepo("src/components/sport/soccer-desk.tsx"),
    /id="soccer-desk-title"/,
  );
  assert.ok(
    burgundyDesks.soccer.links.every(
      ([, href]) => !href.includes("sport=soccer"),
    ),
  );
});

test("the support action is front-loaded only in opt-in Burgundy without a duplicate link", () => {
  const policy = fromRepo("src/components/product-page.tsx");
  assert.match(policy, /kind === "support" && burgundyPresentationEnabled\(\)/);
  assert.match(policy, /kind === "support" && !supportPreview/);
  assert.match(policy, /Sign in is required to submit a report/);
});

test("signed-out Burgundy notifications do not show a misleading empty inbox count", () => {
  const center = fromRepo("src/components/notification-center.tsx");
  assert.match(center, /burgundyPreview && !uid/);
  assert.match(center, /Your activity and alert settings appear after sign-in/);
  assert.match(center, /combinedViewer && !viewer.capabilities.notifications/);
  const drawer = fromRepo("src/components/notification-drawer.tsx");
  assert.match(drawer, /uid&&page&&!notice&&<p aria-live="polite"/);
  assert.doesNotMatch(drawer, /page\?\.counts.unread\?\?counts.unread/);
});

test("desk shortcuts use distinct action labels and preserve the NFL records surfaces", () => {
  assert.deepEqual(Object.values(burgundyDesks).map((desk) => desk.links[0][0]), [
    "NFL games", "NBA games", "NHL games", "College games", "Upcoming matches",
  ]);
  const desk = fromRepo("src/components/desk.tsx");
  assert.doesNotMatch(desk, /HomeRecordCard/);
  assert.match(desk, /<RecordsDashboard\b/);
  assert.match(fromRepo("src/components/vq-lobby.tsx"), /<HomeRecordCard\b/);
});

test("NBA keeps the top Prop Finder shortcut and omits the duplicate promo when the shortcut is present", () => {
  assert.deepEqual(burgundyDesks.nba.links.find(([label]) => label === "Prop Finder"), ["Prop Finder", "/nba?tab=props"]);
  const desk = fromRepo("src/components/nba-desk.tsx");
  const home = fromRepo("src/components/nba-home.tsx");
  // The framed desk carries Prop Finder in its Props tab, so the promo stays off there.
  assert.match(desk, /<NbaHome\s+framed=\{burgundyPreview\}\s+showPropFinderPromo=\{!burgundyPreview\}\s*\/>/);
  assert.match(home, /id: "props"/);
  assert.match(home, /showPropFinderPromo = true/);
  assert.match(home, /\{showPropFinderPromo && <PropFinderLink \/>\}/);
  assert.match(home, /<LiveNow sport="nba" \/>/);
});
