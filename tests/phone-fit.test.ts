import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Mike, Dec 9: Home could be zoomed out on a phone because the Dealer tile row
// sized its grid column (~960px) and widened the whole page.
test("Dealer tiles scroll inside their rail instead of widening the page", () => {
  const tiles = readFileSync(
    "src/components/home2/home-dealer-tiles.css",
    "utf8",
  );
  const home3 = readFileSync("src/components/home3/home3.css", "utf8");
  assert.match(tiles, /\.h3-dl \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
  assert.match(
    home3,
    /\.h3-dealer \{\s*grid-template-columns: minmax\(0, 1fr\);/,
  );
});

test("no page can scroll or zoom sideways past the phone width", () => {
  const base = readFileSync("src/app/base.css", "utf8");
  assert.match(base, /html,\s*body \{\s*overflow-x: clip;\s*\}/);
});

test("Zone posts keep research cards inside the screen", () => {
  const css = readFileSync("src/components/zone2/zone-x.css", "utf8");
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) !important;/);
});

// Mike, Dec 9: with the Zone's top sport row gone, its strip stayed as empty
// space above the title. The title now sits on the page's own top padding.
test("the Zone title adds no extra strip under the header", () => {
  const css = readFileSync("src/app/zone-feed.css", "utf8");
  assert.match(css, /\.zone-feed \.zone-head \{\s*padding: 0 0 8px;\s*\}/);
  assert.doesNotMatch(css, /\.zone-feed \.zone-head \{\s*padding: 16px/);
});
