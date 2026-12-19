import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Home has no standalone cheat sheet buttons; the headline card is the entry", () => {
  assert.doesNotMatch(
    read("src/components/home3/home3.tsx"),
    /Build My (NHL )?Cheat Sheet/,
  );
});

test("a headline linking to a cheat sheet builder says so instead of 'Open desk'", () => {
  const hero = read("src/components/home3/headline-hero.tsx");
  assert.match(
    hero,
    /\/\\\/cheat-sheet\\\/\?\$\/\.test\(h\.link\)\s*\?\s*"Build cheat sheet"/,
  );
  assert.match(hero, /`Open \$\{SPORT_LABEL\[h\.sport\]\} desk`/);
});
