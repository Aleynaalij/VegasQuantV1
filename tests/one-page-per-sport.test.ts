import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";


// Mike, Dec 25: "I only want there to be 1 page per sport". Pages that repeated a desk are gone
// and their old addresses open the desk's own tab, so bookmarks and shared links keep working.
const retired: [string, string][] = [
  ["/nba/analysis", "/nba?tab=trends"],
  ["/nba/rules", "/nba?tab=trends#nba-rulebook"],
  ["/nba/cheat-sheet", "/nba?tab=cheat-sheet"],
  ["/nhl/cheat-sheet", "/nhl?tab=cheat-sheet"],
  ["/nba/props", "/nba?tab=props"],
  ["/matchups", "/nfl"],
  ["/games", "/nfl"],
  ["/research", "/nfl"],
  ["/simulator", "/"],
  ["/replays", "/"],
];

test("every retired duplicate page is deleted and redirects to its desk", async () => {
  const config = (await import("../next.config")).default;
  const rules = (await config.redirects!()) as { source: string; destination: string; has?: unknown }[];
  for (const [from, to] of retired) {
    assert.ok(!existsSync(join("src/app", from, "page.tsx")), `${from} page still exists`);
    assert.ok(
      rules.some((r) => !r.has && r.source === from && r.destination === to),
      `${from} → ${to} redirect missing`,
    );
  }
  // A lounge link for one sport opens that sport's desk research.
  const nba = rules.find((r) => r.source === "/research" && JSON.stringify(r.has).includes('"nba"'));
  assert.equal(nba?.destination, "/nba?tab=props#nba-research");
  assert.ok(!existsSync("src/app/simulator"), "simulator routes remain");
  assert.ok(!existsSync("src/app/api/simulator"), "simulator API remains");
});

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?)$/.test(f) ? [p] : [];
  });

test("no live link points at a retired page", () => {
  const live = files("src").filter(
    (f) => !/\/(staging|design-preview|discovery)\//.test(f) && !f.endsWith("stage-route-policy.ts"),
  );
  const banned =
    /href=["{`]+\/(nba\/analysis|nba\/rules|nba\/cheat-sheet|nhl\/cheat-sheet|simulator|replays)\b|href="\/matchups"|href="\/research"|href="\/nba\/props"/;
  for (const f of live) assert.doesNotMatch(readFileSync(f, "utf8"), banned, f);
});

test("the NBA and NHL desks carry what used to be their own pages", () => {
  const nba = readFileSync("src/components/nba-home.tsx", "utf8");
  assert.match(nba, /id: "trends"/);
  assert.match(nba, /<NbaRulebook \/>/);
  assert.match(nba, /id: "cheat-sheet"/);
  assert.doesNotMatch(nba, /Replays|ReplaysEntry/);
  const nhl = readFileSync("src/components/sport/sport-desk.tsx", "utf8");
  assert.match(nhl, /<NbaCheatSheet sport="nhl" \/>/);
  assert.doesNotMatch(readFileSync("src/components/desk.tsx", "utf8"), /ReplaysEntry/);
});

test("a desk with one tab shows its panel with no tab bar", () => {
  const frame = readFileSync("src/components/sport/desk-frame.tsx", "utf8");
  assert.match(frame, /if \(tabs\.length === 1\)/);
  assert.match(frame, /data-single="true"/);
});

test("guests see one members-only card, not 'unavailable', on desk lines", () => {
  const nba = readFileSync("src/components/nba-dashboard.tsx", "utf8");
  assert.doesNotMatch(nba, /Current pregame lines unavailable/);
  // A members card, without a blanket "every game" coverage claim (Elo, Dec 27).
  assert.match(nba, /<MembersOnly title="FanDuel game lines"/);
  assert.doesNotMatch(nba, /for every game/);
  const nhl = readFileSync("src/components/sport/nhl-dashboard.tsx", "utf8");
  assert.doesNotMatch(nhl, /Markets unavailable/);
  for (const f of [
    "src/components/sport/nhl-scorers.tsx",
    "src/components/sport/nhl-shots.tsx",
    "src/components/sport/sport-desk.tsx",
    "src/components/nba-player-prop.tsx",
    "src/components/nfl-slate.tsx",
  ])
    assert.match(readFileSync(f, "utf8"), /<MembersOnly\b/, f);
});

test("game times read in Eastern time with an ET label", async () => {
  const { gameStartLabel } = await import("../src/components/game-start-label");
  assert.equal(gameStartLabel("2026-12-25T00:00:00Z"), "7:00 PM ET");
  assert.equal(gameStartLabel("2026-07-04T23:30:00Z"), "7:30 PM ET");
  assert.equal(gameStartLabel("not a date"), "Time TBD");
});

test("the members-only card previews a locked tab's columns with no real data", async () => {
  // Components import stylesheets; Node cannot load CSS, so they load as empty modules here.
  // registerHooks is in Node 22.15+ but not in this repo's @types/node yet.
  type Load = (url: string, context: object, next: (url: string, context: object) => unknown) => unknown;
  const nodeModule = await import("node:module");
  const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { load: Load }) => void };
  registerHooks({
    load: (url, context, next) =>
      url.endsWith(".css") ? { format: "commonjs", source: "", shortCircuit: true } : next(url, context),
  });
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const MembersOnly = (await import("../src/components/members-only")).default;
  const html = renderToStaticMarkup(
    createElement(MembersOnly, { title: "Shots on goal", columns: ["Skater", "FanDuel line"] }, "Every skater."),
  );
  assert.match(html, /class="members-only-table" aria-hidden="true"/);
  assert.match(html, /<span>Skater<\/span><span>FanDuel line<\/span>/);
  assert.equal((html.match(/class="members-only-row"/g) ?? []).length, 4);
  assert.match(html, /<b>Shots on goal<\/b><p>Every skater\.<\/p>/);
  assert.match(html, /href="\/membership"[^>]*>Sign in or join/);
  const plain = renderToStaticMarkup(createElement(MembersOnly, { title: "Lines", compact: true }));
  assert.doesNotMatch(plain, /members-only-table/);
  assert.match(plain, /data-compact="true"/);
});

test("the classic (untabbed) desks still open the tools old links point to", () => {
  const nba = readFileSync("src/components/nba-home.tsx", "utf8");
  assert.match(nba, /useClassicTab\(!framed\)/);
  assert.match(nba, /classicTab === "props" \? \(\s*<section id="nba-props"/);
  assert.match(nba, /classicTab === "cheat-sheet" \? \(\s*<section id="nba-cheat-sheet"/);
  const nhl = readFileSync("src/components/sport/sport-desk.tsx", "utf8");
  assert.match(nhl, /sport === "nhl" && classicTab === "cheat-sheet"/);
});

test("a tab link's anchor survives the switch so the rulebook opens at the cited rule", () => {
  const frame = readFileSync("src/components/sport/desk-frame.tsx", "utf8");
  assert.match(frame, /at\.hash = url\.hash;\s+window\.history\.replaceState/);
  assert.match(frame, /dispatchEvent\(new HashChangeEvent\("hashchange"\)\)/);
  const book = readFileSync("src/components/nba-rulebook.tsx", "utf8");
  assert.match(book, /addEventListener\("hashchange", reveal\)/);
});
