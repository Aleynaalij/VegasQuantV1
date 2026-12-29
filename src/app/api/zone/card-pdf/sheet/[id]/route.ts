import { GET as sheetData } from "@/app/api/nba/matchup-sheet/[id]/route";
import { EXPORT_FONT_FAMILY, ensureExportFonts } from "@/lib/export-fonts";
import { passThrough, pdfPage, pdfResponse } from "@/lib/zone-card-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * An NBA matchup cheat sheet as a PDF. Members only: the request goes through the sheet's own
 * route with the caller's Authorization header, so its sign-in, membership and age checks
 * decide, and a refusal comes back with the same status. Drawn with the bundled fonts, because
 * Vercel functions ship none.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const r = await sheetData(req, ctx);
  if (!r.ok) return passThrough(r);
  const data = (await r.json()) as { svg?: string; title?: string };
  if (typeof data.svg !== "string")
    return new Response("Matchup sheet unavailable.", { status: 502, headers: { "Cache-Control": "no-store" } });
  ensureExportFonts();
  const svg = data.svg.replaceAll('font-family="Arial, sans-serif"', `font-family="${EXPORT_FONT_FAMILY}, sans-serif"`);
  const page = await pdfPage(Buffer.from(svg), { density: 144 });
  const { id } = await ctx.params;
  return pdfResponse([page], `vegas-quant-nba-matchup-sheet-${id.slice(0, 8)}`, data.title || "Vegas Quant NBA Matchup Sheet",
    "private, no-store");
}
