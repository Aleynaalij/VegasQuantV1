/**
 * Boxing headshots from Wikimedia Commons (Mike, Dec 12). Pure helpers shared by the
 * boxing-headshots edge function and the desk: matching a fighter to one Wikidata person, reading
 * a Commons photo's licence and author, and folding names so the desk finds approved photos.
 * A fighter is matched only when exactly one Wikidata person carries that exact name (label or
 * English alias), is a boxer, kickboxer or MMA fighter, and has a photo; anything else keeps initials. Every match still
 * waits for an admin's approval before it shows.
 */

/**
 * Wikidata occupations (P106) and sports (P641) that count as a fighter: PropLine's boxing list
 * also carries kickboxers and MMA fighters in boxing matches. Image is P18.
 */
export const BOXER = "Q11338576";
export const BOXING = "Q32112";
export const FIGHTER_JOBS = [BOXER, "Q11296761", "Q11607585"]; // boxer, kickboxer, mixed martial artist
export const FIGHT_SPORTS = [BOXING, "Q178678", "Q114466"]; // boxing, kickboxing, mixed martial arts
/** A no-match fighter is looked up again after this long (a photo may have been added). */
export const RECHECK = 7 * 86400000;

export const foldName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type Row = Record<string, unknown>;
const obj = (v: unknown): Row =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** Who still needs a lookup: on the desk and never looked up, or no match a week ago. */
export function headshotTodo(
  names: unknown,
  known: unknown,
  now: number,
  limit: number,
): string[] {
  const seen = new Map<string, { status: string; checked: number }>();
  for (const k of arr(known)) {
    const r = obj(k);
    const key = str(r.name_key);
    if (key)
      seen.set(key, {
        status: String(r.status),
        checked: Date.parse(String(r.checked_at)),
      });
  }
  const out: string[] = [];
  const keys = new Set<string>();
  for (const n of arr(names)) {
    const name = str(n);
    const key = name ? foldName(name) : "";
    if (!name || !key || name.length > 120 || keys.has(key)) continue;
    keys.add(key);
    const k = seen.get(key);
    if (
      !k ||
      (k.status === "none" &&
        !(Number.isFinite(k.checked) && now - k.checked < RECHECK))
    )
      out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

const claimIds = (e: Row, p: string) =>
  arr(obj(e.claims)[p]).flatMap((c) => {
    const id = obj(obj(obj(c).mainsnak).datavalue).value;
    const q = str(obj(id).id);
    return q ? [q] : [];
  });
const claimString = (e: Row, p: string) =>
  arr(obj(e.claims)[p]).flatMap((c) => {
    const m = obj(obj(c).mainsnak);
    const v = str(obj(m.datavalue).value);
    return v && obj(c).rank !== "deprecated" ? [v] : [];
  });

export type Match =
  | {
      ok: true;
      id: string;
      label: string;
      description: string | null;
      file: string;
    }
  | { ok: false; reason: string };

/**
 * The one Wikidata boxer with this exact name and a photo, from a wbgetentities response.
 * Two or more boxers with the name: no match (the reviewer could not tell them apart either).
 */
export function pickBoxer(name: string, entities: unknown): Match {
  const want = foldName(name);
  const hits = Object.values(obj(obj(entities).entities)).flatMap((v) => {
    const e = obj(v);
    const id = str(e.id);
    if (!id || !/^Q[0-9]{1,12}$/.test(id)) return [];
    const label = str(obj(obj(e.labels).en).value);
    const aliases = arr(obj(e.aliases).en).flatMap((a) => {
      const s = str(obj(a).value);
      return s ? [s] : [];
    });
    if (![label, ...aliases].some((n) => n && foldName(n) === want)) return [];
    const boxer =
      claimIds(e, "P106").some((q) => FIGHTER_JOBS.includes(q)) ||
      claimIds(e, "P641").some((q) => FIGHT_SPORTS.includes(q));
    if (!boxer) return [];
    const human = claimIds(e, "P31");
    if (human.length && !human.includes("Q5")) return [];
    return [
      {
        id,
        label: label ?? name,
        description: str(obj(obj(e.descriptions).en).value),
        file: claimString(e, "P18")[0] ?? null,
      },
    ];
  });
  if (!hits.length) return { ok: false, reason: "No Wikidata fighter with this name" };
  if (hits.length > 1)
    return { ok: false, reason: "More than one fighter with this name" };
  const h = hits[0];
  if (!h.file) return { ok: false, reason: "Wikidata has no photo" };
  if (h.file.length > 240 || /[[\]{}|#<>]/.test(h.file))
    return { ok: false, reason: "Unusable file name" };
  return {
    ok: true,
    id: h.id,
    label: h.label.slice(0, 200),
    description: h.description?.slice(0, 300) ?? null,
    file: h.file,
  };
}

/** Free licences Commons uses that allow reuse with credit (no NC, no ND, no fair use). */
const FREE =
  /^(cc0( 1\.0)?|cc[ -]zero|public domain|pd([ -][a-z0-9.-]+)*|cc by(-sa)? [1-4]\.0( [a-z-]{2,10})?)$/i;
const NO_CREDIT = /^(cc0|cc[ -]zero|public domain|pd)/i;

const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#[0-9]+;|&[a-z]+;/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/** A URL on Wikimedia's image hosts, without tracking parameters. */
function imageUrl(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (
      u.protocol !== "https:" ||
      !/^(upload|thumb)\.wikimedia\.org$/.test(u.hostname) ||
      u.username ||
      u.port
    )
      return null;
    const out = `https://${u.hostname}${u.pathname}`;
    return /^[^\s?#]+$/.test(out) ? out : null;
  } catch {
    return null;
  }
}

export type Photo = {
  file_page: string;
  thumb_url: string;
  license: string;
  license_url: string | null;
  author: string | null;
  restrictions: string | null;
};

/** The photo's thumbnail, licence and author from a Commons imageinfo response, if free. */
export function commonsPhoto(
  body: unknown,
): { ok: true; photo: Photo } | { ok: false; reason: string } {
  const pages = Object.values(obj(obj(obj(body).query).pages));
  if (pages.length !== 1) return { ok: false, reason: "Photo not found" };
  const page = obj(pages[0]);
  const info = obj(arr(page.imageinfo)[0]);
  const meta = obj(info.extmetadata);
  const m = (k: string) => str(obj(meta[k]).value);
  if (page.missing !== undefined || !Object.keys(info).length)
    return { ok: false, reason: "Photo not found" };
  if (!/^image\/(jpeg|png|webp)$/.test(String(info.mime)))
    return { ok: false, reason: "Not a photo" };
  const license = m("LicenseShortName");
  if (!license || !FREE.test(license) || /^true$/i.test(m("NonFree") ?? ""))
    return { ok: false, reason: "Licence not free to reuse" };
  const author = m("Artist") ? decode(m("Artist")!).slice(0, 200) || null : null;
  if (!author && !NO_CREDIT.test(license))
    return { ok: false, reason: "No author to credit" };
  const thumb = imageUrl(info.thumburl);
  const filePage = str(info.descriptionurl);
  if (!thumb || !filePage?.startsWith("https://commons.wikimedia.org/wiki/File:"))
    return { ok: false, reason: "Photo not found" };
  const licenseUrl = str(m("LicenseUrl"));
  const restrictions = m("Restrictions");
  return {
    ok: true,
    photo: {
      file_page: filePage.slice(0, 500),
      thumb_url: thumb,
      license: license.slice(0, 60),
      license_url:
        licenseUrl && /^https?:\/\//.test(licenseUrl)
          ? licenseUrl.replace(/^http:/, "https:").slice(0, 300)
          : null,
      author,
      restrictions: restrictions ? decode(restrictions).slice(0, 200) : null,
    },
  };
}

export type ApprovedHeadshot = {
  name: string;
  thumb_url: string;
  file_page: string;
  license: string;
  license_url: string | null;
  author: string | null;
};

/** Approved photos by folded fighter name, dropping anything not on Wikimedia's hosts. */
export function headshotIndex(rows: unknown): Map<string, ApprovedHeadshot> {
  const out = new Map<string, ApprovedHeadshot>();
  for (const v of arr(rows)) {
    const r = obj(v);
    const name = str(r.name);
    const thumb = imageUrl(r.thumb_url);
    const page = str(r.file_page);
    const license = str(r.license);
    if (
      !name ||
      !thumb ||
      !license ||
      !page?.startsWith("https://commons.wikimedia.org/wiki/File:")
    )
      continue;
    const lu = str(r.license_url);
    out.set(foldName(name), {
      name,
      thumb_url: thumb,
      file_page: page,
      license,
      license_url: lu?.startsWith("https://") ? lu : null,
      author: str(r.author),
    });
  }
  return out;
}
