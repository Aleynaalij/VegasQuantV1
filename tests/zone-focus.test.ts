import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync("src/components/ui.tsx", "utf8");
const lobby = readFileSync("src/components/vq-lobby.tsx", "utf8");

test("VQ Slots is retired: no nav links it and /slots sends old links Home", () => {
  assert.doesNotMatch(ui, /VQ Slots<\/|href=\{feed\}|vq-slots-nav-icon/);
  assert.match(readFileSync("src/app/slots/page.tsx", "utf8"), /redirect\("\/"\)/);
  assert.doesNotMatch(readFileSync("src/components/home3/home3.tsx", "utf8"), /\/slots|VQ Slots/);
  assert.doesNotMatch(readFileSync("src/lib/home2.ts", "utf8"), /\/slots|VQ Slots/);
});

test("the login game (Daily Luck) no longer mounts in the app shell", () => {
  assert.doesNotMatch(readFileSync("src/app/layout.tsx", "utf8"), /DailyLuck|daily-luck/);
});

test("The Zone tab glows in the one tab bar (no separate desktop sidebar)", () => {
  assert.equal(
    ui.match(
      /className=\{`vq-zone-nav \$\{active === "community" \? "active" : ""\}`\}/g,
    )?.length,
    1,
  );
  assert.equal(ui.match(/className="vq-zone-nav-icon"/g)?.length, 1);
  assert.doesNotMatch(ui, /className="sidebar"/);
  assert.match(ui, /import "@\/app\/zone-focus\.css";/);
});

test("Home leads with the glowing Zone spotlight and no longer offers Slots", () => {
  const lede = lobby.indexOf('className="vq-lobby-lede"');
  const spotlight = lobby.indexOf("<ZoneSpotlight />");
  const desks = lobby.indexOf('className="vq-lobby-desks"');
  assert.ok(
    lede > 0 && spotlight > lede && spotlight < desks,
    "spotlight sits between the headline and the sport rooms",
  );
  assert.match(lobby, /href="\/community" className="vq-zone-spotlight"/);
  assert.doesNotMatch(lobby, /\/slots|VqSlots/);
});

test("Zone glow animations stop under reduced motion", () => {
  const css = readFileSync("src/app/zone-focus.css", "utf8");
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.vq-zone-spotlight \{\s*animation: none;/,
  );
});
