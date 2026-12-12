/**
 * Boxing headshots (Mike, Dec 12), every 15 minutes by cron with the feed token. For up to 15
 * fighters on the desk with no lookup yet, one request at a time: Wikidata search for the exact
 * name, keep the one fighter with a photo, read that photo's licence and author from Commons, and store it as 'pending'
 * (nothing shows until an admin approves it) or as 'none' with the reason. Fighters with no match
 * are tried again after a week. If Wikimedia says to slow down (429), the run stops there.
 */
import { createClient } from "@supabase/supabase-js";
import {
  commonsPhoto,
  foldName,
  headshotTodo,
  pickBoxer,
} from "../../../src/lib/boxing-headshots.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
// Wikimedia asks automated clients to identify themselves.
const UA = "VegasQuant-BoxingPhotos/1.0 (https://vegasquant.app)";
const PER_RUN = 15;
/** Pause between fighters, so a run stays well inside Wikimedia's polite-use limits. */
const PAUSE = 1500;
class SlowDown extends Error {}

async function rpc(name: string, args?: Record<string, unknown>) {
  const r = await db.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
async function wiki(host: string, params: Record<string, string>) {
  const q = new URLSearchParams({ format: "json", ...params });
  try {
    const r = await fetch(`https://${host}/w/api.php?${q}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 429) throw new SlowDown();
    if (!r.ok) throw Error();
    return await r.json();
  } catch (e) {
    if (e instanceof SlowDown) throw e;
    throw Error("Wikimedia request failed");
  }
}

async function lookup(name: string) {
  const search = await wiki("www.wikidata.org", {
    action: "wbsearchentities",
    search: name,
    language: "en",
    type: "item",
    limit: "7",
  });
  const ids = (Array.isArray(search?.search) ? search.search : [])
    .map((s: { id?: unknown }) => s?.id)
    .filter((id: unknown) => typeof id === "string" && /^Q[0-9]{1,12}$/.test(id));
  const base = { name, name_key: foldName(name) };
  if (!ids.length)
    return { ...base, status: "none", reason: "No Wikidata fighter with this name" };
  const entities = await wiki("www.wikidata.org", {
    action: "wbgetentities",
    ids: ids.join("|"),
    props: "claims|labels|aliases|descriptions",
    languages: "en",
  });
  const m = pickBoxer(name, entities);
  if (!m.ok) return { ...base, status: "none", reason: m.reason };
  const info = await wiki("commons.wikimedia.org", {
    action: "query",
    titles: `File:${m.file}`,
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime",
    iiurlwidth: "256",
    iiextmetadatafilter:
      "LicenseShortName|LicenseUrl|Artist|NonFree|Restrictions",
  });
  const p = commonsPhoto(info);
  const who = {
    wikidata_id: m.id,
    wikidata_label: m.label,
    wikidata_description: m.description,
  };
  if (!p.ok) return { ...base, ...who, status: "none", reason: p.reason };
  return { ...base, ...who, ...p.photo, status: "pending" };
}

Deno.serve(async (req: Request) => {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  try {
    const todo = await rpc("boxing_headshot_todo");
    const names = headshotTodo(todo?.names, todo?.known, Date.now(), PER_RUN);
    const out = { checked: 0, pending: 0, none: 0, failed: 0, slowed: false };
    for (const [i, name] of names.entries()) {
      if (i) await new Promise((r) => setTimeout(r, PAUSE));
      try {
        const row = await lookup(name);
        await rpc("ingest_boxing_headshot", { p: row });
        out.checked++;
        out[row.status === "pending" ? "pending" : "none"]++;
      } catch (e) {
        if (e instanceof SlowDown) {
          out.slowed = true;
          break;
        }
        // One fighter failing (Wikimedia down, a bad row) does not stop the others.
        out.failed++;
      }
    }
    return Response.json(out);
  } catch (e) {
    const m = e instanceof Error ? e.message : "failed";
    return Response.json({ error: m.slice(0, 120) }, { status: 502 });
  }
});
