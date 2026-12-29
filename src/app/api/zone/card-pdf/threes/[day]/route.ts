import { GET as cardImage } from "@/app/api/nba/threes-card/[day]/route";
import { passThrough, pdfPage, pdfResponse } from "@/lib/zone-card-pdf";

export const runtime = "nodejs";

/** The day's 3PT Volume card as a PDF: the same public card the feed shows, drawn by its own route. */
export async function GET(req: Request, ctx: { params: Promise<{ day: string }> }) {
  const { day } = await ctx.params;
  const r = await cardImage(req, { params: Promise.resolve({ day }) });
  if (!r.ok) return passThrough(r);
  const page = await pdfPage(new Uint8Array(await r.arrayBuffer()));
  return pdfResponse([page], `vegas-quant-3-point-volume-${day}`, `Vegas Quant 3PT Volume ${day}`,
    "public, max-age=600, s-maxage=86400");
}
