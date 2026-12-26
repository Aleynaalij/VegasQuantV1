import { requestUser } from "@/lib/billing-server";
import { loadHomeCheatSheet } from "@/lib/nba-cheat-sheet-loader";
import { renderCheatSheetExportPng } from "@/lib/cheat-sheet-export";
import {
  buildNbaSheetRows,
  nbaRowValues,
  rescoreRow,
} from "@/lib/nba-cheat-sheet-build";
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
      return reply("NBA research access is required.", 403);
    const params = new URL(request.url).searchParams;
    const filters = sheetFilters(params);
    const page = Number(params.get("page") ?? "0");
    if (!filters || !Number.isInteger(page) || page < 0 || page > 100)
      return reply("Invalid sheet filters.", 400);
    const sheet = await loadHomeCheatSheet(auth.db);
    if (params.get("format") !== "png")
      return Response.json(sheet, { headers });
    const all = sheet.nba ? buildNbaSheetRows(sheet.nba, filters) : sheet.rows;
    const filtered = sheetRows(all, filters);
    // The layout follows the answers; the page must be the one the member was shown (an empty
    // sheet is one page with no rows).
    const template = sheetTemplate(filters, filtered, "nba");
    const pages = sheetPages(template, filtered);
    const listed = pages[page];
    if (
      !listed ||
      JSON.stringify(listed.map((r) => r.id)) !==
        JSON.stringify(params.getAll("row"))
    )
      return reply("The sheet has changed. Reload it before exporting.", 409);
    // Lines the member moved with the "any line" stepper: "<row id>~<line>".
    const moved = new Map<string, number>();
    for (const a of params.getAll("adj").slice(0, listed.length)) {
      const at = a.lastIndexOf("~");
      const line = Number(a.slice(at + 1));
      if (at < 1 || !Number.isFinite(line))
        return reply("Invalid sheet filters.", 400);
      moved.set(a.slice(0, at), line);
    }
    const rows = listed.map((r) => {
      const line = moved.get(r.id);
      return line === undefined || !sheet.nba
        ? r
        : (rescoreRow(sheet.nba, r, line) ?? r);
    });
    const png = await renderCheatSheetExportPng({
      slate: sheet.slate,
      filters: sheetFilterLabel(filters, all),
      rows,
      answers: filters,
      template,
      page,
      pages: pages.length,
      games: sheet.nba?.games.map((g) => ({
        id: g.id,
        away: g.away,
        home: g.home,
        awayAbbr: g.awayAbbr,
        homeAbbr: g.homeAbbr,
        tipoff: g.tipoff,
      })),
      values: sheet.nba ? nbaRowValues(sheet.nba, rows) : {},
      loosen: filtered.length
        ? []
        : sheetLoosen(filters, (f) => sheetRows(all, f).length),
    });
    return new Response(new Uint8Array(png), {
      headers: {
        ...headers,
        "Content-Type": "image/png",
        // Shown in the builder as the generated sheet, not offered as a download.
        "Content-Disposition": `inline; filename="Vegas-Quant-NBA-${sheet.slate}.png"`,
      },
    });
  } catch {
    return reply("The cheat sheet could not load. Try again.", 503);
  }
}
