"use client";
import SaveCardImage from "./save-card-image";
import { type CSSProperties } from "react";

import BrandMark, { markSvg } from "./brand-mark";
import { time } from "@/lib/domain";
import {
  CARD_W,
  LEG_SUITS,
  casinoCardTheme,
  cardRank,
  drawCasinoCard,
  suitColor,
  type CasinoCardData,
} from "@/lib/casino-card";
import "./casino-card.css";

function Corner({ data, flip = false }: { data: CasinoCardData; flip?: boolean }) {
  const rank = cardRank(data),
    t = casinoCardTheme(data);
  return (
    <span className={`vqc-corner ${flip ? "vqc-corner-flip" : ""}`} aria-hidden="true">
      {rank === "JOKER" ? (
        <b className="vqc-joker">{[..."JOKER"].map((c, i) => <span key={i}>{c}</span>)}</b>
      ) : (
        <b className={rank.length > 2 ? "vqc-rank-long" : ""}>{rank}</b>
      )}
      <i>{t.suit}</i>
    </span>
  );
}

/** The face of a Vegas Quant card. Controls (copy, tail, details) stay outside the card. */
export default function CasinoCard({ data }: { data: CasinoCardData }) {
  const t = casinoCardTheme(data);
  return (
    <article
      data-palette={t.name}
      className={`vqc vqc-${data.variant}${data.stamp ? " vqc-stamped" : ""}`}
      style={
        {
          "--vqc-accent": t.accent,
          "--vqc-accent-soft": t.accent + "33",
          "--vqc-gold": t.gold,
          "--vqc-felt-a": t.glow,
          "--vqc-felt-b": t.base,
          "--vqc-suit": t.gold,
        } as CSSProperties
      }
      aria-label={[data.eyebrow, data.title, data.market, data.stamp].filter(Boolean).join(" · ")}
    >
      <BrandMark className="vqc-watermark" />
      <Corner data={data} />
      <Corner data={data} flip />
      {data.stamp && <span className="vqc-stamp">{data.stamp}</span>}
      <div className="vqc-face">
        <p className="vqc-eyebrow">{data.eyebrow}</p>
        <h2 className="vqc-title">{data.title}</h2>
        {data.market && <p className="vqc-market">{data.market}</p>}
        {data.matchup && <p className="vqc-matchup">{data.matchup}</p>}
        {data.hero && (
          <div className="vqc-hero">
            <small>{data.hero.label}</small>
            <strong>{data.hero.value}</strong>
            {data.hero.note && <span>{data.hero.note}</span>}
          </div>
        )}
        {data.price && <span className="vqc-price">{data.price}</span>}
        {!!data.legs?.length && (
          <ol className="vqc-legs">
            {data.legs.map((leg, i) => {
              const suit = LEG_SUITS[i % 4];
              return (
                <li key={`${leg.name}-${i}`} className={leg.status ? `vqc-leg-${leg.status}` : ""}>
                  <i style={{ color: suitColor(suit) }} aria-hidden="true">{suit}</i>
                  <span>
                    <b>{leg.name}</b>
                    <small>
                      {leg.market}
                      {leg.note ? ` · ${leg.note}` : ""}
                    </small>
                  </span>
                  {leg.status && leg.status !== "open" && (
                    <em aria-label={leg.status === "won" ? "Leg won" : leg.status === "lost" ? "Leg lost" : "Push"}>
                      {leg.status === "won" ? "✓" : leg.status === "lost" ? "✕" : "–"}
                    </em>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {data.footnote && <p className="vqc-footnote">{data.footnote}</p>}
        <footer className="vqc-foot">
          <span>VEGAS QUANT</span>
          <time dateTime={data.publishedAt}>{time(data.publishedAt)}</time>
        </footer>
      </div>
    </article>
  );
}

let markImage: Promise<HTMLImageElement | null> | null = null;
/** The logo as an image for the canvas. */
function loadMark() {
  markImage ||= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markSvg());
  });
  return markImage;
}

export function CasinoCardDownload({ data, label = "Save image" }: { data: CasinoCardData; label?: string }) {
  const filename = `vegas-quant-${data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "card"}.png`;
  async function render() {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Image export unavailable");
    const css = getComputedStyle(document.body);
    const display = css.getPropertyValue("--font-display").trim() || "Arial";
    const bodyFont = css.getPropertyValue("--font-body").trim() || "Arial";
    await document.fonts?.ready;
    drawCasinoCard(ctx, data, { display: `${display}, Arial, sans-serif`, body: `${bodyFont}, Arial, sans-serif` }, await loadMark());
    const png = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(Error("Export failed"))), "image/png"));
    return png;
  }
  return <div className="vqc-download"><SaveCardImage make={render} filename={filename} label={label}/></div>;
}
