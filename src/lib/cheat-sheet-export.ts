import sharp from "sharp";
import { EXPORT_FONT_FAMILY, ensureExportFonts } from "./export-fonts";
import {
  lineLabel,
  type CheatSheetRow,
  SHEET_PAGE_SIZE,
} from "./nba-cheat-sheet-contract";

type Input = {
  slate: string;
  filters: string;
  rows: readonly CheatSheetRow[];
  /** Defaults to NBA, the first sheet. */
  sport?: "nba" | "nhl";
};
const clean = (v: string, length = 80) =>
  [...v.replace(/[\u0000-\u001f\u007f]/g, " ")]
    .slice(0, length)
    .join("")
    .replace(/[&<>]/g, (c) =>
      c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;",
    );
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
const text = (
  x: number,
  y: number,
  size: number,
  value: string,
  fill = "#fcf4f2",
) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${clean(value)}</text>`;
export function buildCheatSheetExportSvg({
  slate,
  filters,
  rows,
  sport = "nba",
}: Input) {
  const selected = rows.slice(0, SHEET_PAGE_SIZE);
  const bottom = 200 + 142 * Math.max(1, selected.length);
  const cards = selected
    .map((r, i) => {
      const y = 175 + 142 * i;
      const at =
        r.observedAt && Number.isFinite(Date.parse(r.observedAt))
          ? time.format(new Date(r.observedAt))
          : "";
      const quote =
        r.status === "current" && r.price !== null && r.book && at
          ? `${r.book} ${r.price > 0 ? "+" : ""}${r.price} · Captured ${at}`
          : r.status === "reference"
            ? r.alt
              ? "Alternate line · No sportsbook price stored"
              : "Research line · No sportsbook price"
            : r.status === "stale"
              ? `${r.book ? r.book + " · " : ""}Last recorded${at ? " · " + at : ""} · Price withheld`
              : "Sportsbook price unavailable";
      return (
        `<rect x="34" y="${y}" width="832" height="130" rx="16" fill="#3b1d2b"/>` +
        text(51, y + 29, 27, r.player) +
        text(
          51,
          y + 58,
          22,
          `${r.matchup} · ${r.period === "q1" ? "1Q" : "Full Game"} · ${lineLabel(r)}`,
        ) +
        text(51, y + 86, 20, quote, "#e8c8d2") +
        text(
          51,
          y + 114,
          20,
          r.sample
            ? `${r.hits}/${r.sample} recorded appearances cleared${r.basis === "vs" ? " vs this opponent" : r.basis === "split" ? " (home/road split)" : ""} · Misses: ${r.misses}${r.pushes ? " · Pushes: " + r.pushes : ""}`
            : "No recorded sample",
          "#f4cf91",
        )
      );
    })
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${bottom + 56}" font-family="${EXPORT_FONT_FAMILY}, sans-serif"><rect width="100%" height="100%" fill="#251420"/>` +
    text(48, 49, 28, "VEGAS QUANT", "#f4cf91") +
    text(48, 99, 43, `My ${sport === "nhl" ? "NHL" : "NBA"} Cheat Sheet`) +
    text(48, 143, 22, `${slate} · ${filters}`, "#e8c8d2") +
    (cards || text(51, 238, 26, "No rows match these filters.")) +
    text(
      48,
      bottom + 22,
      21,
      "Historical results are not predictions. Prices can change.",
      "#e8c8d2",
    ) +
    "</svg>"
  );
}
export function renderCheatSheetExportPng(input: Input) {
  ensureExportFonts();
  return sharp(Buffer.from(buildCheatSheetExportSvg(input)))
    .png()
    .toBuffer();
}
