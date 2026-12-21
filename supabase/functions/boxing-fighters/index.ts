/**
 * Boxing fighter profiles (Mike, Dec 12), every 15 minutes by cron with the feed token, one request
 * at a time with a pause between fighters:
 *  - first lookups (up to 12 a run) for fighters on the desk: Wikidata search for the exact name,
 *    keep the one fighter, read their English Wikipedia article (record, recent fights, tale of the
 *    tape) and Commons photo (free licences only), and store it 'pending' for an admin to approve,
 *    or 'none' with the reason;
 *  - refreshes (up to 8 a run) of approved fighters' profiles from the same article, every 3 days.
 * If Wikimedia says to slow down (429), the run stops there.
 */
import { createClient } from "@supabase/supabase-js";
import {
  commonsPhoto,
  fighterTodo,
  foldName,
  pickBoxer,
  wikiUrl,
} from "../../../src/lib/boxing-fighters.ts";
import { boxerProfile } from "../../../src/lib/boxing-wiki.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
// Wikimedia asks automated clients to identify themselves.
const UA = "VegasQuant-BoxingFighters/1.0 (https://vegasquant.app)";
const LIMITS = { lookup: 12, refresh: 8 };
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
  const q = new URLSearchParams({ format: "json", formatversion: "2", ...params });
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
/** The article's wikitext; a missing page or a redirect elsewhere reads as no article. */
async function article(title: string) {
  const r = await wiki("en.wikipedia.org", {
    action: "parse",
    page: title,
    prop: "wikitext",
    redirects: "1",
  });
  const text = r?.parse?.wikitext;
  return typeof text === "string" ? text : null;
}

async function lookup(name: string) {
  const base = { name, name_key: foldName(name) };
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
  if (!ids.length)
    return { ...base, status: "none", reason: "No Wikidata fighter with this name" };
  const entities = await wiki("www.wikidata.org", {
    action: "wbgetentities",
    ids: ids.join("|"),
    props: "claims|labels|aliases|descriptions|sitelinks",
    languages: "en",
    sitefilter: "enwiki",
  });
  const m = pickBoxer(name, entities);
  if (!m.ok) return { ...base, status: "none", reason: m.reason };
  const who = {
    wikidata_id: m.id,
    wikidata_label: m.label,
    wikidata_description: m.description,
  };
  const profile = m.wiki ? boxerProfile(await article(m.wiki)) : null;
  let photo = null;
  // A matched biography may have a free lead image even without Wikidata P18.
  // Require the same page, then check Commons licensing and queue for review.
  let file = m.file;
  if (!file && m.wiki && profile) {
    const result = await wiki("en.wikipedia.org", {
      action: "query", titles: m.wiki, prop: "pageimages", piprop: "name", pilicense: "free",
    });
    const pages = result?.query?.pages;
    if (Array.isArray(pages) && pages.length === 1 && pages[0]?.title === m.wiki &&
        typeof pages[0].pageimage === "string" && /^[^|\n]{1,240}\.(png|jpe?g|webp)$/i.test(pages[0].pageimage))
      file = pages[0].pageimage;
  }
  if (file) {
    const info = await wiki("commons.wikimedia.org", {
      action: "query",
      titles: `File:${file}`,
      prop: "imageinfo",
      iiprop: "url|extmetadata|mime",
      iiurlwidth: "256",
      iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|NonFree|Restrictions",
    });
    const p = commonsPhoto(info);
    if (p.ok) photo = p.photo;
  }
  if (!profile && !photo)
    return { ...base, ...who, status: "none", reason: "No usable article or free photo" };
  return {
    ...base,
    ...who,
    ...(photo ?? {}),
    wiki_title: profile && m.wiki ? m.wiki : null,
    wiki_url: profile && m.wiki ? wikiUrl(m.wiki) : null,
    profile,
    status: "pending",
  };
}

Deno.serve(async (req: Request) => {
  const token =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (
    !token ||
    (await rpc("feed_authorize", { p_digest: await sha256(token) })) !== true
  )
    return new Response("Unauthorized", { status: 401 });
  const out = { looked_up: 0, pending: 0, none: 0, refreshed: 0, failed: 0, slowed: false };
  try {
    const todo = await rpc("boxing_fighter_todo");
    const work = fighterTodo(todo?.names, todo?.known, Date.now(), LIMITS);
    const jobs: (() => Promise<void>)[] = [
      ...work.lookup.map((name) => async () => {
        const row = await lookup(name);
        await rpc("ingest_boxing_fighter", { p: row });
        out.looked_up++;
        out[row.status === "pending" ? "pending" : "none"]++;
      }),
      ...work.refresh.map((f) => async () => {
        const profile = boxerProfile(await article(f.wiki_title));
        if (!profile) throw Error("no profile");
        const r = await rpc("ingest_boxing_fighter", {
          p: { refresh: true, name_key: f.name_key, wikidata_id: f.wikidata_id, profile },
        });
        if (r?.stored) out.refreshed++;
      }),
    ];
    for (const [i, job] of jobs.entries()) {
      if (i) await new Promise((r) => setTimeout(r, PAUSE));
      try {
        await job();
      } catch (e) {
        if (e instanceof SlowDown) {
          out.slowed = true;
          break;
        }
        // One fighter failing (Wikimedia down, an odd article) does not stop the others.
        out.failed++;
      }
    }
    return Response.json(out);
  } catch (e) {
    const m = e instanceof Error ? e.message : "failed";
    return Response.json({ error: m.slice(0, 120) }, { status: 502 });
  }
});
