/**
 * The shareable parlay card (the Nov 29–30, 2026 chat cards), drawn on a canvas in the browser so
 * a member can save it and post it: 1080×1350, Vegas Quant gold on ink, the score, each leg with
 * its line and price, the combined price, and the "unofficial" disclaimer.
 */
export type CardLeg = { player: string; label: string; line: string; odds: string };
export type CardInput = {
  title: string;
  subtitle: string;
  away: { abbreviation: string; score: number | null };
  home: { abbreviation: string; score: number | null };
  status: string;
  legs: CardLeg[];
  price: string | null;
};

export const CARD_SIZE = { width: 1080, height: 1350 } as const;
/** The most legs a card shows; the hub stops selection here so the price always matches the legs. */
export const MAX_CARD_LEGS = 8;
const GOLD = "#d4af5f";
const INK = "#f4f1ea";
const MUTED = "#9aa1ad";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shortens `text` with an ellipsis until it fits `max` pixels at the current font. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

export function drawParlayCard(ctx: CanvasRenderingContext2D, card: CardInput) {
  if (card.legs.length > MAX_CARD_LEGS) throw Error(`A card holds at most ${MAX_CARD_LEGS} legs`);
  const { width: W, height: H } = CARD_SIZE;
  const font = (weight: number, size: number) =>
    `${weight} ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#07090d";
  ctx.fillRect(0, 0, W, H);
  const x0 = 40,
    y0 = 40,
    cw = W - 80,
    ch = H - 80;
  const bg = ctx.createLinearGradient(0, y0, 0, y0 + ch);
  bg.addColorStop(0, "#121722");
  bg.addColorStop(1, "#0b0e14");
  roundRect(ctx, x0, y0, cw, ch, 36);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = "rgba(212,175,95,.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const left = x0 + 56,
    right = x0 + cw - 56;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = GOLD;
  ctx.font = font(800, 26);
  ctx.fillText("VEGAS QUANT", left, y0 + 92);
  ctx.font = font(700, 20);
  const tag = "UNOFFICIAL · CHAT ONLY";
  const tw = ctx.measureText(tag).width + 36;
  roundRect(ctx, right - tw, y0 + 58, tw, 46, 23);
  ctx.strokeStyle = "rgba(244,241,234,.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#cfd3dc";
  ctx.fillText(tag, right - tw + 18, y0 + 89);

  ctx.font = font(800, 62);
  ctx.fillStyle = INK;
  ctx.fillText(fit(ctx, card.title, right - left), left, y0 + 190);
  ctx.font = font(400, 26);
  ctx.fillStyle = "#aab0bc";
  ctx.fillText(fit(ctx, card.subtitle, right - left), left, y0 + 236);

  // Score box.
  const sy = y0 + 270;
  roundRect(ctx, left, sy, right - left, 110, 22);
  ctx.fillStyle = "rgba(255,255,255,.04)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.08)";
  ctx.stroke();
  let sx = left + 30;
  const team = (abbr: string, score: number | null) => {
    ctx.font = font(800, 40);
    ctx.fillStyle = INK;
    ctx.fillText(abbr, sx, sy + 70);
    sx += ctx.measureText(abbr).width + 10;
    ctx.font = font(800, 52);
    ctx.fillStyle = GOLD;
    const s = score == null ? "" : String(score);
    ctx.fillText(s, sx, sy + 72);
    sx += ctx.measureText(s).width + 28;
  };
  team(card.away.abbreviation, card.away.score);
  ctx.font = font(800, 40);
  ctx.fillStyle = "#8a909c";
  ctx.fillText("@", sx, sy + 70);
  sx += ctx.measureText("@").width + 28;
  team(card.home.abbreviation, card.home.score);
  ctx.font = font(700, 22);
  ctx.fillStyle = "#ff6b5e";
  const st = card.status.toUpperCase();
  ctx.fillText(st, right - 30 - ctx.measureText(st).width, sy + 64);

  // Legs.
  const legs = card.legs;
  const top = sy + 140,
    bottom = y0 + ch - 230;
  const step = Math.min(118, (bottom - top) / Math.max(legs.length, 1));
  legs.forEach((leg, i) => {
    const y = top + i * step;
    ctx.beginPath();
    ctx.arc(left + 23, y + step / 2, 23, 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.fillStyle = "#0b0e14";
    ctx.font = font(800, 22);
    const n = String(i + 1);
    ctx.fillText(n, left + 23 - ctx.measureText(n).width / 2, y + step / 2 + 8);
    ctx.font = font(800, 30);
    ctx.fillStyle = INK;
    const lineW = Math.max(ctx.measureText(leg.line).width, 120);
    ctx.fillText(fit(ctx, leg.player, right - left - 90 - lineW - 30), left + 68, y + step / 2 - 4);
    ctx.fillText(leg.line, right - ctx.measureText(leg.line).width, y + step / 2 - 4);
    ctx.font = font(400, 20);
    ctx.fillStyle = MUTED;
    ctx.fillText(leg.label, left + 68, y + step / 2 + 26);
    ctx.fillText(leg.odds, right - ctx.measureText(leg.odds).width, y + step / 2 + 26);
    if (i < legs.length - 1) {
      ctx.strokeStyle = "rgba(255,255,255,.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y + step);
      ctx.lineTo(right, y + step);
      ctx.stroke();
    }
  });

  // Payout and disclaimer.
  const py = y0 + ch - 196;
  roundRect(ctx, left, py, right - left, 110, 22);
  const pg = ctx.createLinearGradient(left, 0, right, 0);
  pg.addColorStop(0, "rgba(212,175,95,.22)");
  pg.addColorStop(1, "rgba(212,175,95,.06)");
  ctx.fillStyle = pg;
  ctx.fill();
  ctx.strokeStyle = "rgba(212,175,95,.6)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = font(700, 24);
  ctx.fillStyle = "#e8dcc0";
  ctx.fillText(`${legs.length} LEGS · COMBINED`, left + 30, py + 66);
  ctx.font = font(800, 52);
  ctx.fillStyle = GOLD;
  const price = card.price ? `≈ ${card.price}` : "—";
  ctx.fillText(price, right - 30 - ctx.measureText(price).width, py + 74);
  ctx.font = font(400, 17);
  ctx.fillStyle = "#7d8491";
  ctx.fillText("Live lines at the time of the card; a same-game parlay prices lower. Unofficial research,", left, y0 + ch - 50);
  ctx.fillText("not an official Vegas Quant play. Not a guarantee. 21+, bet responsibly.", left, y0 + ch - 26);
}
