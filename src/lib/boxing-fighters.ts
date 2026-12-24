/**
 * Boxing fighter profiles (Mike, Dec 12). Pure helpers shared by the boxing-fighters edge function
 * and the desk: matching a fighter to one Wikidata person with an English Wikipedia article and/or
 * a Commons photo, reading the photo's licence and author, and turning an approved profile into
 * the fighter card the UFC desk already draws. A fighter is matched only when exactly one Wikidata
 * person carries that exact name (label or English alias) and is a boxer, kickboxer or MMA
 * fighter; anything else keeps initials. Every match waits for an admin's approval before it shows.
 */
import type { Fighter, Method, PastFight } from "./ufc-card.ts";
import type { WikiProfile } from "./boxing-wiki.ts";

/**
 * Wikidata occupations (P106) and sports (P641) that count as a fighter: PropLine's boxing list
 * also carries kickboxers and MMA fighters in boxing matches. Image is P18.
 */
export const BOXER = "Q11338576";
export const BOXING = "Q32112";
export const FIGHTER_JOBS = [BOXER, "Q11296761", "Q11607585"]; // boxer, kickboxer, mixed martial artist
export const FIGHT_SPORTS = [BOXING, "Q178678", "Q114466"]; // boxing, kickboxing, mixed martial arts
/** A no-match fighter is looked up again after this long (an article or photo may appear). */
export const RECHECK = 7 * 86400000;
/** An approved fighter's profile is read again after this long (records change after fights). */
export const REFRESH = 3 * 86400000;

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

export type Todo = {
  lookup: string[];
  refresh: { name: string; name_key: string; wikidata_id: string; wiki_title: string }[];
};
/**
 * Who needs work this run: fighters on the desk never looked up (or no match a week ago), and
 * approved fighters on the desk whose profile is older than REFRESH.
 */
export function fighterTodo(
  names: unknown,
  known: unknown,
  now: number,
  limits: { lookup: number; refresh: number },
): Todo {
  const seen = new Map<string, Row>();
  for (const k of arr(known)) {
    const key = str(obj(k).name_key);
    if (key) seen.set(key, obj(k));
  }
  const out: Todo = { lookup: [], refresh: [] };
  const keys = new Set<string>();
  // A result may arrive after the last price disappears. Keep the same review
  // decision, identity and article. Active bouts still get first priority.
  const archived = [...seen.entries()]
    .filter(([, row]) => row.status === "approved")
    .sort(([, a], [, b]) => Date.parse(String(a.checked_at)) - Date.parse(String(b.checked_at)))
    .map(([key]) => key);
  for (const n of [...arr(names), ...archived]) {
    const name = str(n);
    const key = name ? foldName(name) : "";
    if (!name || !key || name.length > 120 || keys.has(key)) continue;
    keys.add(key);
    const k = seen.get(key);
    const age = k ? now - Date.parse(String(k.checked_at)) : Infinity;
    if (!k || (k.status === "none" && !(age < RECHECK))) {
      if (out.lookup.length < limits.lookup) out.lookup.push(name);
    } else if (
      k.status === "approved" &&
      !(age < REFRESH) &&
      str(k.wikidata_id) &&
      str(k.wiki_title) &&
      out.refresh.length < limits.refresh
    )
      out.refresh.push({
        name,
        name_key: key,
        wikidata_id: str(k.wikidata_id)!,
        wiki_title: str(k.wiki_title)!,
      });
  }
  return out;
}

const claimIds = (e: Row, p: string) =>
  arr(obj(e.claims)[p]).flatMap((c) => {
    const id = obj(obj(obj(c).mainsnak).datavalue).value;
    const q = str(obj(id).id);
    return q && obj(c).rank !== "deprecated" ? [q] : [];
  });
const claimString = (e: Row, p: string) =>
  arr(obj(e.claims)[p]).flatMap((c) => {
    const v = str(obj(obj(obj(c).mainsnak).datavalue).value);
    return v && obj(c).rank !== "deprecated" ? [v] : [];
  });

export type Match =
  | {
      ok: true;
      id: string;
      label: string;
      description: string | null;
      /** Commons file name (P18), when there is one. */
      file: string | null;
      /** English Wikipedia article title, when there is one. */
      wiki: string | null;
    }
  | { ok: false; reason: string };

/**
 * The one Wikidata fighter with this exact name, from a wbgetentities response (claims, labels,
 * aliases, descriptions, sitelinks). Two or more with the name: no match (a reviewer could not
 * tell them apart either). A match needs an English article or a photo to be worth reviewing.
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
    const fighter =
      claimIds(e, "P106").some((q) => FIGHTER_JOBS.includes(q)) ||
      claimIds(e, "P641").some((q) => FIGHT_SPORTS.includes(q));
    if (!fighter) return [];
    const human = claimIds(e, "P31");
    if (human.length && !human.includes("Q5")) return [];
    const file = claimString(e, "P18")[0] ?? null;
    const wiki = str(obj(obj(e.sitelinks).enwiki).title);
    return [
      {
        id,
        label: label ?? name,
        description: str(obj(obj(e.descriptions).en).value),
        file: file && file.length <= 240 && !/[[\]{}|#<>]/.test(file) ? file : null,
        wiki: wiki && wiki.length <= 200 && !/[[\]{}|#<>]/.test(wiki) ? wiki : null,
      },
    ];
  });
  if (!hits.length) return { ok: false, reason: "No Wikidata fighter with this name" };
  if (hits.length > 1)
    return { ok: false, reason: "More than one fighter with this name" };
  const h = hits[0];
  if (!h.file && !h.wiki)
    return { ok: false, reason: "No Wikipedia article or photo" };
  return {
    ok: true,
    id: h.id,
    label: h.label.slice(0, 200),
    description: h.description?.slice(0, 300) ?? null,
    file: h.file,
    wiki: h.wiki,
  };
}

/** The article's URL on English Wikipedia. */
export const wikiUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}`;

/** Free licences Commons uses that allow reuse with credit (no NC, no ND, no fair use). */
const FREE =
  /^(cc0( 1\.0)?|cc[ -]zero|public domain|pd([ -][a-z0-9.-]+)*|cc by(-sa)? ([1-4]\.0|2\.5)( [a-z-]{2,10})?)$/i;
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
  const rawPages = obj(obj(body).query).pages;
  const pages = Array.isArray(rawPages) ? rawPages : Object.values(obj(rawPages));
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

export type ApprovedFighter = {
  name: string;
  wiki_title: string | null;
  wiki_url: string | null;
  profile: WikiProfile | null;
  photo: {
    thumb_url: string;
    file_page: string;
    license: string;
    license_url: string | null;
    author: string | null;
  } | null;
};

const RESULTS = new Set(["W", "L", "D", "NC"]);
/** A stored profile, checked field by field (it came through the database as JSON). */
function cleanProfile(v: unknown): WikiProfile | null {
  const p = obj(v);
  if (!Object.keys(p).length) return null;
  const s = (x: unknown, n: number) => (str(x) ? str(x)!.slice(0, n) : null);
  const n = (x: unknown) =>
    typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1000 ? x : null;
  const r = obj(p.record);
  const sum = obj(p.summary);
  return {
    nickname: s(p.nickname, 60),
    born: /^\d{4}-\d{2}-\d{2}$/.test(String(p.born)) ? String(p.born) : null,
    from: s(p.from, 80),
    height: s(p.height, 40),
    reach: s(p.reach, 40),
    reach_in: n(p.reach_in),
    stance: s(p.stance, 30),
    divisions: arr(p.divisions).flatMap((d) => (str(d) ? [str(d)!.slice(0, 40)] : [])),
    division: s(p.division, 40),
    record:
      n(r.wins) !== null && n(r.losses) !== null
        ? {
            wins: n(r.wins)!,
            losses: n(r.losses)!,
            draws: n(r.draws) ?? 0,
            nc: n(r.nc) ?? 0,
            ko: n(r.ko),
          }
        : null,
    summary: Object.keys(sum).length
      ? {
          ko_wins: n(sum.ko_wins),
          dec_wins: n(sum.dec_wins),
          ko_losses: n(sum.ko_losses),
          dec_losses: n(sum.dec_losses),
        }
      : null,
    fights: arr(p.fights)
      .slice(0, 8)
      .flatMap((f) => {
        const x = obj(f);
        const result = String(x.result);
        const opponent = s(x.opponent, 80);
        if (!RESULTS.has(result) || !opponent) return [];
        return [
          {
            no: n(x.no),
            result: result as "W" | "L" | "D" | "NC",
            record: s(x.record, 20),
            opponent,
            method: /^[A-Z]{2,4}$/.test(String(x.method)) ? String(x.method) : null,
            round: n(x.round),
            scheduled: n(x.scheduled),
            clock: /^\d{1,2}:\d{2}$/.test(String(x.clock)) ? String(x.clock) : null,
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date)) ? String(x.date) : null,
            location: s(x.location, 120),
            notes: s(x.notes, 160),
          },
        ];
      }),
    flags: arr(p.flags).flatMap((f) => (str(f) ? [str(f)!.slice(0, 40)] : [])),
  };
}

/** Approved fighters by folded name, dropping anything off Wikimedia's hosts. */
export function fighterIndex(rows: unknown): Map<string, ApprovedFighter> {
  const out = new Map<string, ApprovedFighter>();
  for (const v of arr(rows)) {
    const r = obj(v);
    const name = str(r.name);
    if (!name) continue;
    const thumb = imageUrl(r.thumb_url);
    const page = str(r.file_page);
    const license = str(r.license);
    const lu = str(r.license_url);
    const wu = str(r.wiki_url);
    out.set(foldName(name), {
      name,
      wiki_title: str(r.wiki_title),
      wiki_url: wu?.startsWith("https://en.wikipedia.org/wiki/") ? wu : null,
      profile: cleanProfile(r.profile),
      photo:
        thumb && license && page?.startsWith("https://commons.wikimedia.org/wiki/File:")
          ? {
              thumb_url: thumb,
              file_page: page,
              license,
              license_url: lu?.startsWith("https://") ? lu : null,
              author: str(r.author),
            }
          : null,
    });
  }
  return out;
}

const METHOD: Record<string, Method> = {
  KO: "ko",
  TKO: "ko",
  RTD: "ko",
  UD: "dec",
  SD: "dec",
  MD: "dec",
  PTS: "dec",
  TD: "dec",
};
const ageOn = (born: string | null, now: number) => {
  if (!born) return null;
  const b = new Date(`${born}T00:00:00Z`);
  const d = new Date(now);
  let a = d.getUTCFullYear() - b.getUTCFullYear();
  if (
    d.getUTCMonth() < b.getUTCMonth() ||
    (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())
  )
    a--;
  return a >= 14 && a <= 70 ? a : null;
};

function lossBy(losses: number, ko: number | null, dec: number | null) {
  const k = ko ?? 0;
  const d = dec ?? Math.max(0, losses - k);
  return { ko: k, sub: 0, dec: d, other: Math.max(0, losses - k - d) };
}

/**
 * One fighter as the UFC desk's card draws them: approved profile and photo when there are, else
 * just the name (initials). The id is the folded name, unique on a bout.
 */
export function boxerCard(
  name: string,
  fighters: Map<string, ApprovedFighter>,
  now: number,
): Fighter {
  const f = fighters.get(foldName(name));
  const p = f?.profile ?? null;
  const r = p?.record ?? null;
  const s = p?.summary ?? null;
  const history: PastFight[] = (p?.fights ?? []).slice(0, 5).map((x) => ({
    date: x.date ?? "",
    result: x.result,
    opponent: x.opponent,
    method: METHOD[x.method ?? ""] ?? "other",
    methodText: x.method ?? "",
    round: x.round,
    clock: x.clock,
    title: /\btitle\b/i.test(x.notes ?? ""),
    event: [x.location, x.notes].filter(Boolean).join(" · "),
  }));
  const parts = name.trim().split(/\s+/);
  const koW = s?.ko_wins ?? r?.ko ?? null;
  const decW = s?.dec_wins ?? (r && koW !== null ? r.wins - koW : null);
  return {
    id: foldName(name),
    name,
    short: parts.length > 1 ? parts.slice(-1)[0] : name,
    record: r ? `${r.wins}-${r.losses}-${r.draws}` : "",
    country: null,
    flag: null,
    headshot: f?.photo?.thumb_url ?? null,
    nickname: p?.nickname ?? null,
    height: p?.height ?? null,
    weight: p?.division ?? null,
    reach: p?.reach ?? null,
    reachIn: p?.reach_in ?? null,
    stance: p?.stance ?? null,
    age: ageOn(p?.born ?? null, now),
    team: p?.from ?? null,
    history,
    finish:
      r && koW !== null && decW !== null
        ? {
            wins: r.wins,
            losses: r.losses,
            winBy: { ko: koW, sub: 0, dec: decW, other: Math.max(0, r.wins - koW - decW) },
            lossBy: lossBy(r.losses, s?.ko_losses ?? null, s?.dec_losses ?? null),
          }
        : null,
  };
}

/** Promoter-confirmed bout classes, scoped to the Christmas Eve card. A fighter's
 * career/profile division is not evidence of a particular contracted class. The
 * promoter's class text, not its unlabeled tale-of-the-tape weights, is used here.
 */
const DUBAI_DAY_START = Date.parse("2026-12-24T05:00:00Z");
const DUBAI_DAY_END = Date.parse("2026-12-25T05:00:00Z");
const DUBAI_PROMOTER_RELEASE = "https://www.mostvaluablepromotions.com/jake-paul-vs-cedric-doumbe-prime-video-dazn-pay-per-view/";
const DUBAI_REVIEWED_CLASSES = [
  { names: ["Yokasta Valle", "Brook Sibrian"], division: "Minimumweight", source: "https://www.mostvaluablepromotions.com/paul-vs-doumbe-dubai-four-world-title-fights-10-new-bouts/" },
  { names: ["Jahmal Harvey", "Craig Morgan"], division: "Lightweight", source: DUBAI_PROMOTER_RELEASE },
  { names: ["Chantelle Cameron", "Mikaela Mayer"], division: "Super welterweight", source: DUBAI_PROMOTER_RELEASE },
];

type BoutIdentity = { home: string; away: string; starts_at: string };
const isDubaiDay = (bout: BoutIdentity) => {
  const start = Date.parse(bout.starts_at);
  return start >= DUBAI_DAY_START && start < DUBAI_DAY_END;
};

export function reviewedBoutDivision(bout: BoutIdentity) {
  if (!isDubaiDay(bout)) return null;
  const pair = [foldName(bout.home), foldName(bout.away)];
  return DUBAI_REVIEWED_CLASSES.find((row) =>
    row.names.every((name) => pair.includes(foldName(name))),
  ) ?? null;
}

/** Keep other events' existing profile fallback; never assign a reviewed Dubai
 * class to a substituted opponent. Date alone does not identify a Dubai event,
 * so unrelated pairs retain their prior behavior. */
export function boutDivision(a: Fighter, b: Fighter, bout?: BoutIdentity): string | null {
  if (bout && isDubaiDay(bout)) {
    const reviewed = reviewedBoutDivision(bout);
    if (reviewed) return reviewed.division;
    const pair = [foldName(bout.home), foldName(bout.away)];
    if (DUBAI_REVIEWED_CLASSES.some((row) => row.names.some((name) => pair.includes(foldName(name))))) return null;
  }
  if (a.weight && b.weight) return a.weight === b.weight ? a.weight : null;
  return a.weight ?? b.weight ?? null;
}
