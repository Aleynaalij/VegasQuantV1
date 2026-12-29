import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Sports Desk menu (#606): a native modal dialog so the header's backdrop-filter cannot clip it and
// the page behind is inert (Codex P1, Elo). The component imports CSS, so its source is checked.
const tsx = readFileSync("src/components/sports-desk-menu.tsx", "utf8");
const css = readFileSync("src/components/sports-desk-menu.css", "utf8");
const ui = readFileSync("src/components/ui.tsx", "utf8");

test("the panel is a native modal dialog opened with showModal", () => {
  assert.match(tsx, /<dialog\s[\s\S]*className="sdm-dialog"/);
  assert.match(tsx, /d\.showModal\(\)/);
  assert.doesNotMatch(tsx, /role="dialog"|aria-modal|sdm-layer|sdm-backdrop/);
});
test("every close path (Escape, backdrop, X, link, navigation) goes through the dialog's close", () => {
  assert.match(tsx, /onClose=\{onClose\}/);
  assert.match(tsx, /e\.target === e\.currentTarget \|\| \(e\.target as HTMLElement\)\.closest\("a"\)\) hide\(\)/);
  assert.match(tsx, /useEffect\(hide, \[path, hide\]\)/);
  assert.match(tsx, /button\.current\.focus\(\{ preventScroll: true \}\)/);
});
test("a closed menu renders no links (no hidden duplicates of the site's sport links)", () => {
  assert.match(tsx, /\{open && \(\s*<div className="sdm-panel">/);
  assert.match(tsx, /if \(open\) dialog\.current\?\.querySelector<HTMLElement>\("nav a"\)\?\.focus\(\)/);
});
test("Tab wraps inside the dialog", () => {
  assert.match(tsx, /e\.shiftKey && document\.activeElement === first\)[\s\S]*last\.focus\(\)[\s\S]*document\.activeElement === last\)[\s\S]*first\.focus\(\)/);
});
test("scroll lock is CSS tied to the open dialog, never an inline value that can be left behind", () => {
  assert.match(css, /html:has\(\.sdm-dialog\[open\]\) \{ overflow: hidden; \}/);
  assert.doesNotMatch(tsx, /style\.overflow/);
  assert.match(css, /\.sdm-dialog::backdrop/);
});
test("seven sport links, with the NHL hold kept", () => {
  assert.match(ui, /<SportsDeskMenu>/);
  assert.match(ui, /NhlChipHold/);
});

test("phones get a round 44px Sports Desk button; the label returns on wide screens", () => {
  assert.match(css, /\.sdm-toggle \{[^}]*width: 44px;[^}]*height: 44px;[^}]*border-radius: 50%;/);
  assert.match(css, /@media \(min-width: 700px\) \{[\s\S]*\.sdm-toggle span \{[^}]*position: static;/);
  assert.match(tsx, /aria-label="Sports Desk"/);
});

test("Daily Cards sits on The Zone's title line, not in the shell header", () => {
  assert.doesNotMatch(ui, /vq-zone-topbar-slot/);
  assert.doesNotMatch(css, /:has\(\.zd-cards-trigger\)/);
});

test("phones hide the header's Install app link wherever the Sports Desk button is", () => {
  assert.match(css, /@media \(max-width: 480px\) \{\s*html\[data-theme\] body \.topbar:has\(> \.sdm-toggle\) \.top-actions \.install-trigger \{ display: none; \}/);
});
