import { NextResponse } from "next/server";
import { clientErrorReport } from "@/lib/client-error-report";

/**
 * Receives a browser render crash (see src/lib/client-error-report.ts) and writes one log line, so
 * a "The desk hit a snag" page can be diagnosed from the deployment's runtime logs. It stores
 * nothing and returns nothing; the body is re-shaped and capped here, never logged raw.
 */
export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (!text || text.length > 4000) return new NextResponse(null, { status: 204 });
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  const error = Object.assign(new Error(String(raw.message ?? "unknown")), {
    stack: ["Error", ...(Array.isArray(raw.stack) ? raw.stack.map(String) : [])].join("\n"),
    digest: typeof raw.digest === "string" ? raw.digest : undefined,
  });
  const report = clientErrorReport(String(raw.where ?? "unknown"), error, String(raw.path ?? ""));
  console.error(`client-error ${JSON.stringify(report)}`);
  return new NextResponse(null, { status: 204 });
}
