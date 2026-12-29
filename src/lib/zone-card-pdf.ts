import sharp from "sharp";
import { pdfFromJpegs, type PdfPage } from "./pdf-from-jpegs";

/** A drawn card (PNG or SVG bytes) as one PDF page. */
export async function pdfPage(image: Buffer | Uint8Array, options?: { density?: number }): Promise<PdfPage> {
  const { data, info } = await sharp(Buffer.from(image), options?.density ? { density: options.density } : undefined)
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer({ resolveWithObject: true });
  return { jpeg: new Uint8Array(data), width: info.width, height: info.height };
}

/** Opens in the browser's PDF viewer (inline), with a sensible name if saved. */
export function pdfResponse(pages: PdfPage[], name: string, title: string, cache: string) {
  const body = pdfFromJpegs(pages, title);
  return new Response(body as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name.replace(/[^\w.-]/g, "-")}.pdf"`,
      "Content-Length": String(body.length),
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Pass an upstream refusal through unchanged in status, as plain text. */
export async function passThrough(r: Response) {
  const type = r.headers.get("content-type") || "";
  const message = type.includes("json")
    ? ((await r.json().catch(() => null)) as { error?: string } | null)?.error
    : await r.text().catch(() => "");
  return new Response(message || "Card unavailable", {
    status: r.status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
