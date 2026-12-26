import test from "node:test";
import type React from "react";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Page from "../src/app/game/[sport]/[slug]/page";

// LAUNCH-HARDENING-02: an old exact-game Research lounge bookmark opens that game, not the desk's
// default slate, for every sport the lounge carried; a sport-scoped link opens that sport's desk.

type Rule = { source: string; destination: string; has?: { key: string; value?: string }[] };
const rules = async () =>
  ((await (await import("../next.config")).default.redirects!()) as Rule[]).filter(
    (r) => r.source === "/research",
  );

const ID = "87d839b9-01c5-4d20-a6ba-b929ed61ab28";

test("an exact-game lounge link is routed to /game/<sport>/<id> before any sport or default rule", async () => {
  const list = await rules();
  const exact = list.findIndex((r) => r.has?.some((h) => h.key === "event"));
  assert.equal(exact, 0, "the exact-game rule is checked first");
  const rule = list[exact];
  assert.equal(rule.destination, "/game/:eventSport/:eventId");
  const value = new RegExp(`^${rule.has![0].value}$`);
  for (const sport of ["nfl", "nba", "nhl", "ncaab"]) {
    const m = value.exec(`${sport}:${ID}`);
    assert.equal(m?.groups?.eventSport, sport);
    assert.equal(m?.groups?.eventId, ID);
  }
  // Anything that is not a known sport and a full game id falls through to the desk rules.
  for (const bad of [`mlb:${ID}`, "nba:123", `nba:${ID}x`, `nba:${ID.slice(0, 30)}`, "nba:"])
    assert.equal(value.test(bad), false, bad);
});

test("a sport-scoped lounge link opens that sport's own desk; college basketball is not sent to NFL", async () => {
  const list = await rules();
  const to = (sport: string) =>
    list.find((r) => r.has?.some((h) => h.key === "sport" && h.value === sport))?.destination;
  assert.equal(to("nba"), "/nba?tab=props#nba-research");
  // Other desks open at their top: their section fragments differ by layout and access, so a
  // fragment could point at nothing (checked in a browser in both layouts).
  for (const sport of ["nfl", "nhl", "ncaab", "soccer"]) assert.equal(to(sport), `/${sport}`, sport);
  assert.equal(list.at(-1)?.destination, "/nfl");
  assert.equal(list.at(-1)?.has, undefined, "the unscoped default stays last");
});

/** Run the /game page and return where it redirected (or "404", or "rendered" with its markup). */
async function open(sport: string, slug: string, rows: unknown[] | Response) {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(decodeURIComponent(String(url)));
    if (rows instanceof Response) return rows.clone();
    return new Response(JSON.stringify(rows), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const el = await Page({ params: Promise.resolve({ sport, slug }), searchParams: Promise.resolve({}) });
    const { renderToStaticMarkup } = await import("react-dom/server");
    return { to: "rendered", html: renderToStaticMarkup(el as React.ReactElement), asked };
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return { to: digest.split(";")[2], asked };
    if (digest.includes("404") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK")) return { to: "404", asked };
    throw e;
  } finally {
    globalThis.fetch = real;
  }
}

test("a game id opens that game's hub, looked up in that sport's own table", async () => {
  const cases = [
    ["nba", "mia-orl-20261016", "/nba/games/mia-orl-20261016", "/rest/v1/nba_games?"],
    ["nfl", "jax-den-2026-2-2", "/matchups/jax-den-2026-2-2", "/rest/v1/games?"],
    ["nhl", "bos-tor-401900001", "/nhl/games/bos-tor-401900001", "sport=eq.nhl"],
    ["ncaab", "mia-fla-401906769", "/ncaab/games/mia-fla-401906769", "sport=eq.ncaab"],
  ] as const;
  for (const [sport, slug, path, table] of cases) {
    const r = await open(sport, ID, [{ slug }]);
    assert.equal(r.to, path, sport);
    assert.ok(r.asked.some((u) => u.includes(table) && u.includes(`id=eq.${ID}`)), `${sport} reads ${table}`);
  }
});

test("an unknown game id is a 404, never another game or a guessed desk", async () => {
  for (const sport of ["nba", "nfl", "nhl", "ncaab"]) assert.equal((await open(sport, ID, [])).to, "404", sport);
});

test("a lookup that could not run says so and offers a retry, not a false not-found", async () => {
  const down = new Response(JSON.stringify({ message: "upstream timeout" }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  });
  for (const sport of ["nba", "nfl", "nhl", "ncaab"]) {
    const r = await open(sport, ID, down);
    assert.equal(r.to, "rendered", sport);
    assert.match(r.html!, /couldn’t be opened right now/);
    assert.match(r.html!, new RegExp(`href="/game/${sport}/${ID}">Try again`));
    assert.doesNotMatch(r.html!, /isn’t on the board/);
  }
});

test("a slug still opens directly without a database read", async () => {
  const r = await open("ncaab", "mia-fla-401906769", []);
  assert.equal(r.to, "/ncaab/games/mia-fla-401906769");
  assert.equal(r.asked.length, 0);
});

test("the Zone's guest research link follows the Zone's sport", () => {
  const src = readFileSync("src/components/community-feed.tsx", "utf8");
  assert.match(src, /zone-entry-research"\s*href=\{sport === "all" \? "\/nfl" : isSport\(sport\) \? SPORTS\[sport\]\.home : `\/\$\{sport\}`\}/);
  assert.doesNotMatch(src, /zone-entry-research" href="\/nfl"/);
});
