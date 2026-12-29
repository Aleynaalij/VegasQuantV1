/**
 * A PDF with one full-bleed JPEG per page. Daily Cards open as real PDFs (Mike, Dec 29): the
 * cards are already drawn as images by their own routes, so each page holds that drawing at
 * its own size (1px = 0.5pt: a 1080×1350 card is a 540×675pt page). No dependency: JPEG goes
 * into a PDF unchanged (DCTDecode), so the writer only lays out objects and the xref table.
 */
export type PdfPage = { jpeg: Uint8Array; width: number; height: number };

export function pdfFromJpegs(pages: PdfPage[], title = "Vegas Quant"): Uint8Array {
  if (!pages.length) throw Error("A PDF needs at least one page");
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array) => { chunks.push(b); length += b.length; };
  const text = (s: string) => push(enc.encode(s));
  // Object numbers: 1 catalog, 2 pages, 3 info, then per page: page, image, content.
  const n = pages.length;
  const pageObj = (i: number) => 4 + i * 3;
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    text(`${id} 0 obj\n`);
    body();
    text("\nendobj\n");
  };
  const pdfString = (s: string) =>
    `(${s.replace(/[^\x20-\x7e]/g, "").replace(/[\\()]/g, (c) => `\\${c}`)})`;
  text("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  object(1, () => text("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () =>
    text(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] >>`),
  );
  object(3, () => text(`<< /Title ${pdfString(title)} /Producer (Vegas Quant) >>`));
  pages.forEach((p, i) => {
    if (!(p.width > 0 && p.height > 0)) throw Error("Page image has no size");
    const w = +(p.width / 2).toFixed(2), h = +(p.height / 2).toFixed(2);
    const id = pageObj(i);
    object(id, () =>
      text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`),
    );
    object(id + 1, () => {
      text(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      text("\nendstream");
    });
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im${i} Do Q`;
    object(id + 2, () => text(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const total = 4 + n * 3;
  const xref = length;
  text(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let id = 1; id < total; id++) text(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  text(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
