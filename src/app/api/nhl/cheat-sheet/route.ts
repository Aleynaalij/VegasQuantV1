import { requestUser } from "@/lib/billing-server";
import { loadNhlCheatSheet } from "@/lib/nhl-cheat-sheet-loader";
import { renderCheatSheetExportPng } from "@/lib/cheat-sheet-export";
import {
  sheetFilterLabel,
  sheetFilters,
  sheetRows,
} from "@/lib/nba-cheat-sheet-contract";
import {
  sheetLoosen,
  sheetPages,
  sheetTemplate,
} from "@/lib/cheat-sheet-template";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
  "X-Content-Type-Options": "nosniff",
};
const reply = (error: string, status: number) =>
  Response.json({ error }, { headers, status });
export async function GET(request: Request) {
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1")
    return reply("Cheat sheets aren’t enabled in this preview.", 404);
  try {
    const auth = await requestUser(request);
    if (!auth || auth.user.is_anonymous)
      return reply("Sign in to build your cheat sheet.", 401);
    const [access, age] = await Promise.all([
      auth.db.rpc("membership_status"),
      auth.db.rpc("age_verification_status"),
    ]);
    if (
      access.error ||
      typeof access.data?.allowed !== "boolean" ||
      age.error ||
      typeof age.data?.required !== "boolean" ||
      typeof age.data?.verified !== "boolean"
    )
      return reply("Research access could not be checked.", 503);
    if (
      access.data?.allowed !== true ||
      (age.data.required && !age.data.verified)
    )
      return reply("NHL research access is required.", 403);
    const params = new URL(request.url).searchParams;
    const filters = sheetFilters(params);
    const page = Number(params.get("page") ?? "0");
    if (!filters || !Number.isInteger(page) || page < 0 || page > 100)
      return reply("Invalid sheet filters.", 400);
    const sheet = await loadNhlCheatSheet(auth.db);
    if (params.get("format") !== "png")
      return Response.json(sheet, { headers });
    const filtered = sheetRows(sheet.rows, filters);
    const template = sheetTemplate(filters, filtered, "nhl");
    const pages = sheetPages(template, filtered);
    const rows = pages[page];
    if (
      !rows ||
      JSON.stringify(rows.map((r) => r.id)) !==
        JSON.stringify(params.getAll("row"))
    )
      return reply("The sheet has changed. Reload it before exporting.", 409);
    const png = await renderCheatSheetExportPng({
      sport: "nhl",
      slate: sheet.slate,
      filters: sheetFilterLabel(filters, sheet.rows),
      rows,
      answers: filters,
      template,
      page,
      pages: pages.length,
      loosen: filtered.length
        ? []
        : sheetLoosen(filters, (f) => sheetRows(sheet.rows, f).length),
    });
    return new Response(new Uint8Array(png), {
      headers: {
        ...headers,
        "Content-Type": "image/png",
        "Content-Disposition": `inline; filename="Vegas-Quant-NHL-${sheet.slate}.png"`,
      },
    });
  } catch {
    return reply("The cheat sheet could not load. Try again.", 503);
  }
}
