import { NextResponse } from "next/server";
import { parseClientErrorBody } from "@/lib/client-error-report";

/**
 * Receives a browser render crash (see src/lib/client-error-report.ts) and writes one log line, so
 * a "The desk hit a snag" page can be diagnosed from the deployment's runtime logs. It stores
 * nothing and returns nothing; the body is re-shaped and capped here, never logged raw.
 */
export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (!text || text.length > 4000)
    return new NextResponse(null, { status: 204 });
  const report = parseClientErrorBody(text);
  if (!report) return new NextResponse(null, { status: 204 });
  console.error(`client-error ${JSON.stringify(report)}`);
  return new NextResponse(null, { status: 204 });
}
