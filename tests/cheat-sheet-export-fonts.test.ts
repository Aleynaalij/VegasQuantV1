import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { buildCheatSheetExportSvg } from "../src/lib/cheat-sheet-export";
import {
  EXPORT_FONT_DIR,
  EXPORT_FONT_FAMILY,
  ensureExportFonts,
} from "../src/lib/export-fonts";

test("export points fontconfig at the bundled TTFs, not system fonts", () => {
  assert.ok(readdirSync(EXPORT_FONT_DIR).some((f) => f.endsWith(".ttf")));
  const file = ensureExportFonts();
  assert.equal(process.env.FONTCONFIG_FILE, file);
  assert.ok(file && existsSync(file));
  assert.match(
    readFileSync(file, "utf8"),
    new RegExp(`<dir>${EXPORT_FONT_DIR}</dir>`),
  );
});

test("export SVG names the bundled family first", () => {
  const svg = buildCheatSheetExportSvg({
    slate: "Dec 19",
    filters: "Overs",
    rows: [],
  });
  assert.ok(svg.includes(`font-family="${EXPORT_FONT_FAMILY}, sans-serif"`));
});

test("export routes trace the font files into the serverless bundle", () => {
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  for (const route of ["/api/nba/cheat-sheet", "/api/nhl/cheat-sheet"])
    assert.ok(
      config.includes(`"${route}": ["./src/assets/fonts/*.ttf"]`),
      route,
    );
});
