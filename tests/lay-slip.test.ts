import test from "node:test";
import assert from "node:assert/strict";
import { deskSlipState } from "../src/lib/nba-desk-view";
import { existsSync, readFileSync } from "node:fs";
import {
  layLineCurrent,
  combinedPrice,
  flipLeg,
  legClosed,
  defaultLayTitle,
  parseSlip,
  saveRequest,
  savedPrice,
  slipText,
  toggleLeg,
  SLIP_MAX,
  type SlipLeg,
} from "../src/lib/lay-slip";

const NOW = Date.parse("2026-12-04T20:00:00Z");
const leg = (o: Partial<SlipLeg> = {}): SlipLeg => ({
  key: "1|player_points|g1",
  player: "James Harden",
  athleteId: "3992",
  stat: "PTS",
  line: 19.5,
  side: "over",
  over: -113,
  under: -107,
  game: "CLE @ CHI",
  tipoff: "2026-12-05T01:00:00Z",
  addedAt: "2026-12-04T19:00:00Z",
  ...o,
});

test("NBA dock hides expired slips and stays dismissed until another addition", () => {
  const stale = leg({ expiresAt: new Date(NOW).toISOString() });
  const first = leg();
  const second = leg({ key: "2", athleteId: "2", player: "Second" });
  assert.equal(deskSlipState([], [], NOW).visible, false);
  assert.equal(deskSlipState([stale], [], NOW).visible, false);
  const shown = deskSlipState([stale, first, second], [], NOW);
  assert.equal(shown.visible, true);
  assert.deepEqual(shown.active, [first, second]);
  assert.equal(
    deskSlipState([first, second], shown.active, NOW).visible,
    false,
  );
  assert.equal(deskSlipState([first], shown.active, NOW).visible, false);
  assert.equal(
    deskSlipState(toggleLeg([first], { ...second }), shown.active, NOW).visible,
    true,
  );
  assert.equal(
    deskSlipState([first], [], Date.parse(first.tipoff)).visible,
    false,
  );
});

test("tapping a leg adds it, tapping again removes it", () => {
  const one = toggleLeg([], leg());
  assert.equal(one.length, 1);
  assert.deepEqual(toggleLeg(one, leg()), []);
});

test("one target per player and stat: a new line replaces the old one", () => {
  const s = toggleLeg(toggleLeg([], leg()), leg({ key: "alt", line: 22.5 }));
  assert.deepEqual(
    s.map((l) => l.key),
    ["alt"],
  );
  const both = toggleLeg(s, leg({ key: "reb", stat: "REB", line: 5.5 }));
  assert.equal(both.length, 2);
});

test("the slip stops at its cap", () => {
  let s: SlipLeg[] = [];
  for (let i = 0; i < SLIP_MAX + 3; i++)
    s = toggleLeg(s, leg({ key: `k${i}`, player: `P${i}` }));
  assert.equal(s.length, SLIP_MAX);
});

test("flipping switches the side and the price used", () => {
  const s = flipLeg([leg()], leg().key);
  assert.equal(s[0].side, "under");
});

test("combined price multiplies quoted prices and never guesses", () => {
  const a = leg({ key: "a", player: "A", over: 100 });
  const b = leg({ key: "b", player: "B", over: 100 });
  assert.equal(combinedPrice([a, b], NOW), 300);
  assert.equal(combinedPrice([a], NOW), null, "one open leg");
  assert.equal(
    combinedPrice([a, leg({ key: "c", player: "C", over: null })], NOW),
    null,
    "a leg without a price",
  );
  const tipped = leg({ key: "d", player: "D", tipoff: "2026-12-04T19:00:00Z" });
  assert.ok(legClosed(tipped, NOW));
  assert.equal(combinedPrice([a, tipped], NOW), null, "tipped legs drop out");
});

test("shared text lists open legs and the research disclaimer", () => {
  const t = slipText(
    [leg(), leg({ key: "x", player: "Old", tipoff: "2026-12-01T00:00:00Z" })],
    NOW,
  );
  assert.match(t, /James Harden over 19\.5 PTS \(CLE @ CHI\) -113/);
  assert.doesNotMatch(t, /Old/);
  assert.match(t, /not a wager confirmation/);
});

test("stored slips are validated before they are shown", () => {
  assert.deepEqual(parseSlip(null), []);
  assert.deepEqual(parseSlip("{not json"), []);
  assert.deepEqual(parseSlip('{"a":1}'), []);
  const good = leg();
  const raw = JSON.stringify([
    good,
    good,
    { ...good, key: "bad", stat: "AST" },
    { ...good, key: "bad2", line: "19.5" },
    { ...good, key: "bad3", player: "<script>".repeat(30) },
  ]);
  assert.deepEqual(parseSlip(raw), [good]);
});

test("Build a Lay page uses the Prop Finder rows and keeps the saved lays below", () => {
  const page = readFileSync("src/app/parlays/page.tsx", "utf8");
  assert.match(page, /<BuildALayBoard \/>/);
  assert.match(page, /<ParlayWorkshop mode="parlays" \/>/);
  const board = readFileSync("src/components/nba-props-board.tsx", "utf8");
  assert.match(board, /\{builder && showDock \? <LaySlipDock slip=\{slip\} \/> : null\}/);
  const multipage = readFileSync("src/components/build-a-lay-board.tsx", "utf8");
  assert.match(multipage, /<NbaPropsBoardView builder slip=\{slip\} \/>/);
  assert.match(multipage, /<BookLines key=\{sport\} sport=\{sport\} slip=\{slip\} \/>/);
  assert.equal(multipage.match(/<LaySlipDock slip=\{slip\} \/>/g)?.length, 1);
});

test("one place for props: no Props tab, Home's full list opens Build a Lay", () => {
  const ui = readFileSync("src/components/ui.tsx", "utf8");
  const nav = ui.slice(ui.indexOf('className="mobile-nav"'));
  assert.doesNotMatch(nav.slice(0, nav.indexOf("</nav>")), /href="\/nba\/props"/);
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(home, /href: "\/parlays",\s*label: bookCount \? `\$\{bookCount\} book lines` : "Prop Finder"/);
});

test("Lays is not a primary tab, and saved lays stay one tap away from Account (Mike, Dec 28)", () => {
  const ui = readFileSync("src/components/ui.tsx", "utf8");
  const nav = ui.slice(ui.indexOf('className="mobile-nav"'));
  const tabs = nav.slice(0, nav.indexOf("</nav>"));
  assert.doesNotMatch(tabs, /href="\/parlays"/);
  assert.doesNotMatch(tabs, />\s*Lays\s*</);
  const account = readFileSync("src/components/account-table.tsx", "utf8");
  assert.match(account, /<Link href="\/parlays">\s*Your lays/);
  // The routes themselves are untouched.
  assert.ok(existsSync("src/app/parlays/page.tsx") && existsSync("src/app/parlays/tailed/page.tsx"));
});

test("saving sends only what the server re-checks: never a price, never a tipped-off leg", () => {
  const req = saveRequest(
    [
      leg({ key: "g1|player_points|3992|19.5" }),
      leg({ key: "g1|player_rebounds|3992|5.5", stat: "REB", line: 5.5, side: "under" }),
      leg({ key: "g0|player_points|1|10.5", player: "Gone", tipoff: "2026-12-04T19:00:00Z" }),
    ],
    NOW,
  );
  assert.deepEqual(req, [
    { game_id: "g1", market: "player_points", player: "James Harden", athlete_id: "3992", line: 19.5, side: "over" },
    { game_id: "g1", market: "player_rebounds", player: "James Harden", athlete_id: "3992", line: 5.5, side: "under" },
  ]);
  assert.ok(req.every((l) => !("price" in l) && !("over" in l)));
  assert.equal(defaultLayTitle([leg(), leg({ key: "b", player: "B" })], NOW), "2-leg lay · Dec 4");
});

test("a saved lay's combined price uses its saved quotes and never guesses", () => {
  const s = (price: number | null) => ({
    game_id: "g", game: "A @ B", tipoff: "", player: "P", athlete_id: null,
    market: "player_points" as const, line: 1.5, side: "over" as const, price, quoted_at: "",
  });
  assert.equal(savedPrice([s(100), s(100)]), 300);
  assert.equal(savedPrice([s(100)]), null);
  assert.equal(savedPrice([s(100), s(null)]), null);
});

test("Build a Lay keeps saved slips in My saved lays, and Home drops My Lays and Saved", () => {
  const page = readFileSync("src/app/parlays/page.tsx", "utf8");
  assert.match(page, /<SavedPropLays \/>/);
  const sheet = readFileSync("src/components/lay-slip.tsx", "utf8");
  assert.match(sheet, /rpc\("create_member_prop_lay"/);
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.doesNotMatch(home, /label: "My Lays"|label: "Saved"/);
});

test("a line can be added while it is the current fetch: 7h, 3h or 1h by time to tip", () => {
  const now = Date.parse("2026-12-04T11:00:00Z");
  const ago = (h: number) => new Date(now - h * 3600000).toISOString();
  const tip = (h: number) => new Date(now + h * 3600000).toISOString();
  // Tonight's 7 PM game at 6 AM: lines fetched at 1:16 AM are still the current fetch.
  assert.equal(layLineCurrent(ago(4.75), tip(13), now), true);
  assert.equal(layLineCurrent(ago(7.5), tip(13), now), false);
  assert.equal(layLineCurrent(ago(2.5), tip(5), now), true);
  assert.equal(layLineCurrent(ago(3.5), tip(5), now), false);
  assert.equal(layLineCurrent(ago(0.5), tip(1), now), true);
  assert.equal(layLineCurrent(ago(1.5), tip(1), now), false);
  assert.equal(layLineCurrent(ago(0.1), tip(-0.1), now), false, "tipped off");
  assert.equal(layLineCurrent(null, tip(5), now), false);
  assert.equal(layLineCurrent(new Date(now + 3600000).toISOString(), tip(5), now), false, "future quote");
  const board = readFileSync("src/components/nba-props-board.tsx", "utf8");
  assert.match(board, /!layLineCurrent\(r\.trend\.observedAt, r\.game\.tipoff, Date\.now\(\)\)/);
});

test("Prop Finder is Build a Lay: every Prop Finder link opens it, and Home has no separate Build a Lay", () => {
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.match(home, /\{ href: "\/parlays", label: "Prop Finder"/);
  assert.doesNotMatch(home, /label: "Build a Lay"|href="\/nba\/props"|href: "\/nba\/props"/);
  assert.doesNotMatch(readFileSync("src/components/prop-finder-link.tsx", "utf8"), /\/nba\/props/);
  assert.doesNotMatch(readFileSync("src/components/nba-home.tsx", "utf8"), /href="\/nba\/props"/);
  // The old address opens the NBA desk's Prop Finder tab (one page per sport, Dec 25).
  assert.match(readFileSync("next.config.ts", "utf8"), /source: "\/nba\/props",\s+destination: "\/nba\?tab=props"/);
});

test("the board carries the slip styles, so /nba/props lays out add buttons and the dock like /parlays", () => {
  assert.match(readFileSync("src/components/nba-props-board.tsx", "utf8"), /import "@\/app\/lay-slip\.css";/);
});

test("Records is admin-only: Home has no Records tile, and the tab bar keeps it behind AdminOnly", () => {
  const home = readFileSync("src/components/home3/home3.tsx", "utf8");
  assert.doesNotMatch(home, /label: "Records"|\/nba\/records/);
  const ui = readFileSync("src/components/ui.tsx", "utf8");
  assert.match(ui, /<AdminOnly>\s*<Link[\s\S]*?Records\s*<\/Link>\s*<\/AdminOnly>/);
});
