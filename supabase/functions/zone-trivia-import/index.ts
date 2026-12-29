/**
 * Zone trivia import (Mike, Dec 28), weekly by cron with the feed token. Reads up to four pages
 * of Open Trivia DB's Sports category (one request every 6 seconds, as the API asks), keeps the
 * NBA, NFL and MLB questions, and stores them as pending for an admin to approve on /admin/trivia.
 * Questions already stored are skipped. Nothing is published from here.
 */
import { createClient } from "@supabase/supabase-js";
import { triviaRow, type TriviaImportRow } from "../../../src/lib/zone-trivia-import.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const PAGES = 4;
const PAUSE = 6000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc(name: string, args?: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function get(url: string) {
  const r = await fetch(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error(`Open Trivia DB ${r.status}`);
  return await r.json();
}

Deno.serve(async (req: Request) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token || (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true)
    return new Response("Unauthorized", { status: 401 });
  const out = { fetched: 0, kept: 0, stored: 0, pages: 0, stopped: "" };
  try {
    // A session token keeps one run from receiving the same question twice.
    const session = await get("https://opentdb.com/api_token.php?command=request");
    const tok = typeof session?.token === "string" ? session.token : "";
    const rows = new Map<string, TriviaImportRow>();
    for (let i = 0; i < PAGES; i++) {
      if (i) await sleep(PAUSE);
      const q = new URLSearchParams({ amount: "50", category: "21", encode: "url3986" });
      if (tok) q.set("token", tok);
      const page = await get(`https://opentdb.com/api.php?${q}`);
      if (page?.response_code !== 0 || !Array.isArray(page.results)) {
        out.stopped = `response_code ${page?.response_code}`;
        break;
      }
      out.pages++;
      out.fetched += page.results.length;
      for (const r of page.results) {
        const row = triviaRow(r);
        if (row) rows.set(row.external_key, row);
      }
    }
    out.kept = rows.size;
    if (rows.size) out.stored = Number(await rpc("zone_trivia_import", { p_rows: [...rows.values()] })) || 0;
  } catch (e) {
    out.stopped = e instanceof Error ? e.message : "failed";
  }
  return Response.json(out);
});
