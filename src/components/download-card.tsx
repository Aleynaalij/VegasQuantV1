"use client";
import SaveCardImage from "./save-card-image";

import { vqCardPalette } from "@/lib/vq-card-palette";

export type DownloadCardSection = { heading: string; text: string };

/** Exports supplied publication content only, never account details or UI controls. */
export default function DownloadCard({ title, subtitle, publishedAt, sections, label = "Save image" }: {
  title: string;
  subtitle?: string;
  publishedAt: string;
  sections: DownloadCardSection[];
  label?: string;
}) {
  async function preview() {
    const width = 1080, padding = 72, contentWidth = width - padding * 2;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image export unavailable");
    type Row = { text: string; y: number; font: string; color: string };
    const rows: Row[] = [];
    let y = 0;
    const palette = vqCardPalette(`${publishedAt}:${title}`);
    const date = new Date(publishedAt);
    const stamp = Number.isFinite(date.getTime())
      ? date.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET"
      : "Publication time unavailable";
    function wrap(text: string, font: string) {
      context!.font = font;
      const lines: string[] = [];
      for (const paragraph of text.split(/\r?\n/)) {
        let line = "";
        for (const word of paragraph.split(/\s+/).filter(Boolean)) {
          const proposed = line ? `${line} ${word}` : word;
          if (context!.measureText(proposed).width <= contentWidth) { line = proposed; continue; }
          if (line) { lines.push(line); line = ""; }
          for (const character of word) {
            if (context!.measureText(line + character).width > contentWidth) { lines.push(line); line = ""; }
            line += character;
          }
        }
        if (line) lines.push(line);
      }
      return lines;
    }
    function header() {
      y = 105;
      rows.push({ text: "VEGAS QUANT / THE ZONE", y, font: "bold 30px Arial", color: palette.gold });
      y += 86;
      for (const text of wrap(title, "bold 52px Arial")) {
        rows.push({ text, y, font: "bold 52px Arial", color: "#f6f3eb" }); y += 68;
      }
      y += 12;
      if (subtitle) for (const text of wrap(subtitle, "32px Arial")) {
        rows.push({ text, y, font: "32px Arial", color: "#cbc8bb" }); y += 45;
      }
      y += 16;
      rows.push({ text: `Published ${stamp}`, y, font: "28px Arial", color: "#cbc8bb" });
      y += 80;
    }
    header();
    for (const section of sections) {
      if (!section.text.trim()) continue;
      // Sources stay readable on a phone; full clickable URLs remain in The Zone.
      const text = section.heading === "Sources" || section.heading === "Source"
        ? section.text.replace(/https:\/\/[^\s]+/g, url => { try { return new URL(url).hostname; } catch { return url; } })
        : section.text;
      const headingLines = wrap(section.heading, "bold 34px Arial");
      const lines = wrap(text, "40px Arial");
      for (const heading of headingLines) {
        rows.push({ text: heading, y, font: "bold 34px Arial", color: palette.accent }); y += 48;
      }
      y += 12;
      for (const line of lines) {
        rows.push({ text: line, y, font: "40px Arial", color: "#f6f3eb" }); y += 56;
      }
      y += 42;
    }
    const height = Math.max(1920, y + 145);
    canvas.width = width;
    canvas.height = height;
    context.fillStyle = palette.base;
    context.fillRect(0, 0, width, height);
    context.strokeStyle = palette.gold;
    context.lineWidth = 2;
    context.strokeRect(24, 24, width - 48, height - 48);
    context.fillStyle = palette.accent;
    context.fillRect(24, 24, width - 48, 8);
    for (let watermarkY = 760; watermarkY < height - 200; watermarkY += 690) {
      context.save();
      context.translate(width / 2, watermarkY);
      context.rotate(-Math.PI / 6);
      context.globalAlpha = 0.1;
      context.fillStyle = palette.gold;
      context.font = "bold 116px Arial";
      context.textAlign = "center";
      context.fillText("Vegas Quant", 0, 0);
      context.restore();
    }
    for (const row of rows) {
      context.font = row.font;
      context.fillStyle = row.color;
      context.fillText(row.text, padding, row.y);
    }
    context.fillStyle = "#cbc8bb";
    context.font = "28px Arial";
    context.fillText("vegasquant.app", padding, height - 110);
    context.font = "24px Arial";
    context.fillText("Original publication. Verify current availability and price.", padding, height - 60);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error("Image export failed")), "image/png"),
    );
    return blob;
  }
  const filename = `vegas-quant-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "card"}.png`;
  return (
    <div className="download-card" style={{ marginTop: 16 }}>
      <SaveCardImage make={preview} filename={filename} label={label}/>
    </div>
  );
}
