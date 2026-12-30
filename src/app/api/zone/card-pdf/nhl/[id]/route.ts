import { GET as chartImage } from "@/app/api/nhl/chart/[id]/[page]/route";
import { passThrough, pdfPage, pdfResponse } from "@/lib/zone-card-pdf";

export const runtime = "nodejs";
const PAGES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** A published NHL chart package as one PDF: its nine public chart pages, in order. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const first = await chartImage(req, { params: Promise.resolve({ id, page: "1" }) });
  if (!first.ok) return passThrough(first);
  const rest = await Promise.all(
    PAGES.slice(1).map((page) => chartImage(req, { params: Promise.resolve({ id, page: String(page) }) })),
  );
  const failed = rest.find((r) => !r.ok);
  if (failed) return passThrough(failed);
  const pages = await Promise.all(
    [first, ...rest].map(async (r) => pdfPage(new Uint8Array(await r.arrayBuffer()))),
  );
  return pdfResponse(pages, `vegas-quant-nhl-${id}`, "Vegas Quant NHL Charts", "public, max-age=600, s-maxage=86400");
}
