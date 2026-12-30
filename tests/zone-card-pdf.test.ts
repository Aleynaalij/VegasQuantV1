import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { pdfFromJpegs } from "../src/lib/pdf-from-jpegs";
import { pdfPage } from "../src/lib/zone-card-pdf";
import { todaysResearchPins } from "../src/lib/zone-sheet-pins";

const jpeg = async (w: number, h: number) =>
  pdfPage(await sharp({ create: { width: w, height: h, channels: 3, background: "#331122" } }).png().toBuffer());

test("one JPEG page per card, sized 0.5pt per pixel, with a valid xref table", async () => {
  const pages = [await jpeg(1080, 1350), await jpeg(1080, 1350)];
  const pdf = pdfFromJpegs(pages, "Vegas Quant (test)");
  const text = Buffer.from(pdf).toString("latin1");
  assert.match(text, /^%PDF-1\.4\n/);
  assert.match(text, /\/Type \/Pages \/Count 2 /);
  assert.equal(text.match(/\/MediaBox \[0 0 540 675\]/g)?.length, 2);
  assert.equal(text.match(/\/Filter \/DCTDecode/g)?.length, 2);
  assert.match(text, /\/Title \(Vegas Quant \\\(test\\\)\)/);
  // Every xref entry points at the start of its object.
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  assert.equal(text.slice(start, start + 4), "xref");
  const entries = text.slice(start).split("\n").slice(3).filter((l) => / 00000 n $/.test(l));
  entries.forEach((l, i) => {
    const at = Number(l.slice(0, 10));
    assert.equal(text.slice(at, at + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`);
  });
  // Each stream's /Length is exact.
  for (const m of text.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
    const from = m.index! + m[0].length;
    assert.equal(text.slice(from + Number(m[1]), from + Number(m[1]) + 10), "\nendstream");
  }
});

test("a PDF needs a page", () => {
  assert.throws(() => pdfFromJpegs([]));
});

const post = (id: string, title: string, body: string, card: string | null, sport: string) => ({
  id, title, body, sport, legs: [], card, created_at: "2026-12-29T15:00:00Z",
});

test("Daily Cards point each published card at its PDF; the matchup sheet needs the member", () => {
  const now = new Date("2026-12-29T18:00:00Z");
  const nhlId = "11111111-2222-4333-8444-555555555555";
  const pins = todaysResearchPins(
    [post("a1", "3PT Volume", "x", "nba-threes:2026-12-29", "nba")],
    [post("b1", "NHL Charts · AAA at BBB", "x", `nhl-charts:${nhlId}`, "nhl")],
    "all",
    now,
  );
  const volume = pins.find((p) => p.label === "3PT Volume")!;
  assert.equal(volume.pdf, "/api/zone/card-pdf/threes/2026-12-29");
  assert.equal(volume.members, undefined);
  const chart = pins.find((p) => p.label === "AAA at BBB")!;
  assert.equal(chart.pdf, `/api/zone/card-pdf/nhl/${nhlId}`);
  // The NHL builder is a tool, not a published card: it stays a link.
  assert.equal(pins.find((p) => p.label === "NHL Cheat Sheet")!.pdf, undefined);
});

test("the sheet opens PDFs in a new tab and fetches members-only ones with the token", () => {
  const tsx = readFileSync(new URL("../src/components/zone2/zone-daily.tsx", import.meta.url), "utf8");
  assert.match(tsx, /href=\{pin\.members \? pin\.href : pin\.pdf\}\s*target="_blank"/);
  assert.match(tsx, /void openMemberPdf\(pin\.pdf, pin\.href\)/);
  const open = readFileSync(new URL("../src/lib/open-card-pdf.ts", import.meta.url), "utf8");
  assert.match(open, /window\.open\("", "_blank"\)/);
  assert.match(open, /Authorization: `Bearer \$\{session\.access_token\}`/);
  assert.match(open, /if \(!session\) return go\(fallback\)/);
  const sheet = readFileSync(new URL("../src/app/api/zone/card-pdf/sheet/[id]/route.ts", import.meta.url), "utf8");
  // The members-only PDF goes through the sheet's own route, with its access checks.
  assert.match(sheet, /import \{ GET as sheetData \} from "@\/app\/api\/nba\/matchup-sheet\/\[id\]\/route"/);
  assert.match(sheet, /"private, no-store"/);
});
