/**
 * A boxer's English Wikipedia article -> the profile the boxing desk shows (Mike, Dec 12: "last 5
 * fights of boxer etc good data like UFC"). Reads the {{Infobox boxer}} (also when embedded in
 * another infobox), the {{BoxingRecordSummary}} and the professional record table. Pure and
 * defensive: anything it cannot read cleanly is left out rather than guessed. Text is CC BY-SA,
 * credited with a link on the desk.
 */

export type WikiFight = {
  no: number | null;
  result: "W" | "L" | "D" | "NC";
  /** The fighter's record after this fight, e.g. "25–1". */
  record: string | null;
  opponent: string;
  /** As the table writes it: KO, TKO, RTD, UD, SD, MD, PTS, TD, DQ, NC. */
  method: string | null;
  round: number | null;
  scheduled: number | null;
  clock: string | null;
  /** YYYY-MM-DD when the date reads cleanly, else null. */
  date: string | null;
  location: string | null;
  notes: string | null;
};
export type WikiRecord = {
  wins: number;
  losses: number;
  draws: number;
  nc: number;
  ko: number | null;
};
export type WikiProfile = {
  nickname: string | null;
  born: string | null;
  from: string | null;
  height: string | null;
  reach: string | null;
  reach_in: number | null;
  stance: string | null;
  /** Divisions the infobox lists, lightest first as written. */
  divisions: string[];
  /** The division of the latest title fight or the only listed one; null when unclear. */
  division: string | null;
  record: WikiRecord | null;
  summary: {
    ko_wins: number | null;
    dec_wins: number | null;
    ko_losses: number | null;
    dec_losses: number | null;
  } | null;
  /** Newest first, at most eight. */
  fights: WikiFight[];
  /** Things a reviewer should look at, e.g. "record_mismatch". */
  flags: string[];
};

/** Divisions, heaviest wins ties on overlapping words ("super featherweight" before "featherweight"). */
export const DIVISIONS = [
  "Minimumweight",
  "Light flyweight",
  "Flyweight",
  "Super flyweight",
  "Bantamweight",
  "Super bantamweight",
  "Featherweight",
  "Super featherweight",
  "Lightweight",
  "Super lightweight",
  "Welterweight",
  "Super welterweight",
  "Middleweight",
  "Super middleweight",
  "Light heavyweight",
  "Cruiserweight",
  "Bridgerweight",
  "Heavyweight",
] as const;
const ALIASES: [RegExp, string][] = [
  [/\b(mini ?flyweight|strawweight|minimum ?weight)\b/, "Minimumweight"],
  [/\b(junior|super) flyweight\b/, "Super flyweight"],
  [/\blight flyweight\b/, "Light flyweight"],
  [/\b(junior|super) bantamweight\b/, "Super bantamweight"],
  [/\b(junior|super) featherweight\b/, "Super featherweight"],
  [/\b(junior|super|light) welterweight\b/, "Super lightweight"],
  [/\b(junior|super) lightweight\b/, "Super lightweight"],
  [/\b(junior|super|light) middleweight\b/, "Super welterweight"],
  [/\bsuper middleweight\b/, "Super middleweight"],
  [/\blight heavyweight\b/, "Light heavyweight"],
  [/\b(cruiserweight|junior heavyweight)\b/, "Cruiserweight"],
  [/\bbridgerweight\b/, "Bridgerweight"],
  [/\bflyweight\b/, "Flyweight"],
  [/\bbantamweight\b/, "Bantamweight"],
  [/\bfeatherweight\b/, "Featherweight"],
  [/\blightweight\b/, "Lightweight"],
  [/\bwelterweight\b/, "Welterweight"],
  [/\bmiddleweight\b/, "Middleweight"],
  [/\bheavyweight\b/, "Heavyweight"],
];
/** The one division a piece of text names, if exactly one. */
export function divisionOf(text: string | null): string | null {
  if (!text) return null;
  let t = text.toLowerCase().replace(/[-‐–]/g, " ");
  const found: string[] = [];
  for (const [re, d] of ALIASES) {
    if (re.test(t)) {
      found.push(d);
      t = t.replace(new RegExp(re.source, "g"), " ");
    }
  }
  const uniq = [...new Set(found)];
  return uniq.length === 1 ? uniq[0] : null;
}

/** Split on a separator outside [[...]] and {{...}}. */
export function splitTop(s: string, sep = "|"): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "{{" || two === "[[") {
      depth++;
      cur += two;
      i++;
      continue;
    }
    if ((two === "}}" || two === "]]") && depth > 0) {
      depth--;
      cur += two;
      i++;
      continue;
    }
    if (depth === 0 && s.startsWith(sep, i)) {
      out.push(cur);
      cur = "";
      i += sep.length - 1;
      continue;
    }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** The balanced {{...}} starting at index i (i points at "{{"), or null. */
function template(s: string, i: number): string | null {
  let depth = 0;
  for (let j = i; j < s.length - 1; j++) {
    if (s[j] === "{" && s[j + 1] === "{") {
      depth++;
      j++;
    } else if (s[j] === "}" && s[j + 1] === "}") {
      depth--;
      j++;
      if (depth === 0) return s.slice(i, j + 1);
    }
  }
  return null;
}

const pad = (n: string) => n.padStart(2, "0");
function inner(name: string, params: string[]): string {
  const n = name.trim().toLowerCase();
  const pos = params.filter((p) => !/^\s*[a-z_]+\s*=/i.test(p)).map((p) => p.trim());
  const named = Object.fromEntries(
    params
      .filter((p) => /^\s*[a-z_]+\s*=/i.test(p))
      .map((p) => {
        const k = p.indexOf("=");
        return [p.slice(0, k).trim().toLowerCase(), p.slice(k + 1).trim()];
      }),
  );
  if (/^(birth date( and age)?|bda|birth-date)$/.test(n)) {
    const [y, m, d] = pos;
    return /^\d{4}$/.test(y ?? "") && /^\d{1,2}$/.test(m ?? "") && /^\d{1,2}$/.test(d ?? "")
      ? `${y}-${pad(m)}-${pad(d)}`
      : "";
  }
  if (/^(plainlist|ubl|unbulleted list|hlist|flatlist|bulleted list)$/.test(n))
    return pos
      .flatMap((p) => p.split(/\n\s*\*+/))
      .map((p) => p.replace(/^\s*\*+/, "").trim())
      .filter(Boolean)
      .join("; ");
  if (n === "height") {
    if (named.ft) return `${named.ft} ft ${named.in ?? 0} in`;
    if (named.m) return `${named.m} m`;
    return "";
  }
  if (n === "convert") return pos[0] && pos[1] ? `${pos[0]} ${pos[1]}` : "";
  if (n === "!") return "|";
  if (/^(small|nowrap|abbr|nobr|nowrap begin|sortname|lang|tooltip|abbrlink)$/.test(n))
    return n === "sortname" ? pos.slice(0, 2).join(" ") : (pos[0] ?? "");
  if (/^(yes2|no2|draw2|nc2|n\/a|flagicon|flag icon|flagdeco|refn|efn|sfn|citation needed|cn)$/.test(n))
    return "";
  if (/^(flag|flagcountry)$/.test(n)) return pos[0] ?? "";
  return pos.length === 1 && !params.some((p) => p.includes("=")) ? pos[0] : "";
}

/** Wikitext -> plain text: refs, comments and markup out; templates and links read. */
export function plain(raw: string): string {
  let s = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>/]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<br\s*\/?>/gi, "; ");
  // Innermost templates first, until none remain.
  for (let guard = 0; guard < 50 && s.includes("{{"); guard++) {
    const next = s.replace(/\{\{([^{}]*)\}\}/g, (_, body: string) => {
      const parts = splitTop(body);
      return inner(parts[0] ?? "", parts.slice(1));
    });
    if (next === s) break;
    s = next;
  }
  return s
    .replace(/\[\[(?:file|image):[^\]]*\]\]/gi, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&ndash;/g, "–")
    .replace(/\s+/g, " ")
    .trim();
}

const num = (s: string | undefined) => {
  const v = plain(s ?? "");
  return /^\d{1,4}$/.test(v) ? Number(v) : null;
};
const cap = (s: string | null, n: number) =>
  s && s.trim() ? s.trim().slice(0, n) : null;

/** Top-level params of a template body ("Name\n|a=1\n|b=2") as lowercase keys. */
function params(body: string): Record<string, string> {
  const parts = splitTop(body.slice(2, -2));
  const out: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const k = p.indexOf("=");
    if (k > 0) out[p.slice(0, k).trim().toLowerCase()] = p.slice(k + 1).trim();
  }
  return out;
}

function findTemplate(w: string, name: RegExp): string | null {
  const re = new RegExp(`\\{\\{\\s*${name.source}`, "i");
  const m = re.exec(w);
  return m ? template(w, m.index) : null;
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};
/** "14 Mar 2026", "Aug 21, 2026", "2026-03-14" -> "2026-03-14". */
export function isoDate(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return t;
  m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})$/.exec(t);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${pad(m[1])}`;
  m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(t);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${MONTHS[m[1].toLowerCase()]}-${pad(m[2])}`;
  return null;
}

const RESULT: Record<string, WikiFight["result"]> = {
  win: "W",
  loss: "L",
  draw: "D",
  nc: "NC",
  "no contest": "NC",
};

/** The professional boxing record section: heading to the next heading of the same level. */
function recordSection(w: string): string | null {
  const m = /\n(==+)\s*(?:professional )?(?:boxing )?record(?: in (?:professional )?boxing)?\s*\1\s*\n/i.exec(
    w,
  );
  const alt = m ?? /\n(==+)\s*professional boxing record\s*\1/i.exec(w);
  if (!alt) return null;
  const level = alt[1].length;
  const rest = w.slice(alt.index + alt[0].length);
  const end = new RegExp(`\\n={2,${level}}[^=]`).exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

/** Rows of the first wikitable in a section: header labels and each row's cells, as wikitext. */
function table(section: string): { head: string[]; rows: string[][] } | null {
  const start = section.indexOf("{|");
  if (start < 0) return null;
  const end = section.indexOf("\n|}", start);
  const body = section.slice(start, end < 0 ? undefined : end);
  const chunks = body.split(/\n\|-[^\n]*/);
  let head: string[] = [];
  const rows: string[][] = [];
  const cellText = (c: string) => {
    const parts = splitTop(c);
    // "align=left|Text" or 'style="..."|Text': drop the attributes.
    return parts.length > 1 && /^\s*[a-z-]+\s*=/i.test(parts[0]) && !parts[0].includes("[[")
      ? parts.slice(1).join("|")
      : c;
  };
  for (const chunk of chunks) {
    const lines = chunk
      .split("\n")
      .filter((l) => l.trim() !== "" && !l.startsWith("{|") && !l.startsWith("|+"));
    if (lines.length && lines.every((l) => l.startsWith("!"))) {
      head = lines.flatMap((l) => splitTop(l.slice(1), "!!")).map((c) => plain(cellText(c)).toLowerCase());
      continue;
    }
    const cells: string[] = [];
    for (const l of lines) {
      if (l.startsWith("|") && !l.startsWith("|}") && !l.startsWith("|+")) {
        for (const c of splitTop(l.slice(1), "||")) cells.push(cellText(c));
      } else if (cells.length) cells[cells.length - 1] += `\n${l}`;
    }
    if (cells.length) rows.push(cells);
  }
  return head.length ? { head, rows } : null;
}

function fightRow(head: string[], cells: string[]): WikiFight | null {
  const col = (re: RegExp) => {
    const i = head.findIndex((h) => re.test(h));
    return i >= 0 && i < cells.length ? cells[i] : undefined;
  };
  const resultText = plain(col(/^result/) ?? "").toLowerCase();
  const result = RESULT[resultText];
  const opponent = cap(plain(col(/^opponent/) ?? ""), 80);
  if (!result || !opponent) return null;
  const rt = plain(col(/^round/) ?? "");
  const rm = /^(\d{1,2})(?:\s*\((\d{1,2})\))?(?:\s*,\s*(\d{1,2}:\d{2}))?/.exec(rt);
  const method = plain(col(/^(type|method)/) ?? "").toUpperCase();
  const recordText = plain(col(/^record/) ?? "");
  return {
    no: num(col(/^no/)),
    result,
    record: /^\d{1,3}(–|-)\d{1,3}((–|-)\d{1,3})?( \(\d{1,2} ?nc\))?$/i.test(recordText)
      ? recordText.replace(/-/g, "–")
      : null,
    opponent,
    method: /^[A-Z]{2,4}$/.test(method) ? method : null,
    round: rm ? Number(rm[1]) : null,
    scheduled: rm?.[2] ? Number(rm[2]) : null,
    clock: rm?.[3] ?? null,
    date: isoDate(plain(col(/^date/) ?? "")),
    location: cap(plain(col(/^location/) ?? ""), 120),
    notes: cap(plain(col(/^notes/) ?? ""), 160),
  };
}

/** The profile from a boxer's article, or null when there is no boxer infobox or record table. */
export function boxerProfile(wikitext: unknown): WikiProfile | null {
  if (typeof wikitext !== "string" || wikitext.length > 2_000_000) return null;
  const w = `\n${wikitext}`;
  const box = findTemplate(w, /infobox boxer/);
  const ib = box ? params(box) : {};
  const sec = recordSection(w);
  const t = sec ? table(sec) : null;
  const sumT = sec ? findTemplate(sec, /boxingrecordsummary/) : null;
  const sum = sumT ? params(sumT) : null;
  const fights = (t?.rows ?? [])
    .map((r) => fightRow(t!.head, r))
    .filter((f): f is WikiFight => !!f)
    .sort((a, b) => (b.no ?? 0) - (a.no ?? 0))
    .slice(0, 8);
  if (!box && !fights.length) return null;

  const divisions = plain(ib.weight ?? ib.weight_class ?? "")
    .split(/;|,|\n/)
    .map((d) => divisionOf(d))
    .filter((d): d is string => !!d);
  // Current division: the latest fight that names one (a title fight), else the only one listed.
  const fromFights =
    fights
      .slice(0, 4)
      .map((f) => divisionOf(f.notes))
      .find(Boolean) ?? null;
  const division = fromFights ?? (new Set(divisions).size === 1 ? divisions[0] : null);

  const wins = num(ib.wins);
  const losses = num(ib.losses);
  const flags: string[] = [];
  let record: WikiRecord | null =
    wins !== null && losses !== null
      ? { wins, losses, draws: num(ib.draws) ?? 0, nc: num(ib.no_contests) ?? 0, ko: num(ib.ko) }
      : null;
  // The table's latest record is the newest figure; when it and the infobox disagree, the table
  // wins (it is updated with each fight) and the reviewer is told.
  const latest = fights.find((f) => f.record)?.record;
  if (latest) {
    const [w2, l2, d2] = latest.replace(/\s*\(.*\)$/, "").split("–").map(Number);
    if (record && (record.wins !== w2 || record.losses !== l2 || record.draws !== (d2 || 0)))
      flags.push("record_mismatch");
    record = {
      wins: w2,
      losses: l2,
      draws: d2 || 0,
      nc: record?.nc ?? 0,
      ko: record && record.wins === w2 ? record.ko : null,
    };
  }
  const reachText = cap(plain(ib.reach ?? ""), 40);
  const reachIn = reachText ? /(\d{2})(?:\s*(?:\+\s*)?(\d)\/(\d))?\s*in/.exec(reachText) : null;
  // The birth date can sit in an outer infobox (Infobox person with the boxer one embedded).
  const bornRaw =
    ib.birth_date ??
    /\{\{\s*birth date(?: and age)?\s*\|[^{}]*\}\}/i.exec(w.slice(0, 20000))?.[0] ??
    "";
  const born = plain(bornRaw);
  return {
    nickname: cap(plain(ib.nickname ?? "").split(";")[0] ?? null, 60),
    born: /^\d{4}-\d{2}-\d{2}$/.test(born) ? born : null,
    from: cap(plain(ib.birth_place ?? ""), 80),
    height: cap(plain(ib.height ?? ""), 40),
    reach: reachText,
    reach_in: reachIn ? Number(reachIn[1]) + (reachIn[2] ? Number(reachIn[2]) / Number(reachIn[3]) : 0) : null,
    stance: cap(plain(ib.stance ?? "").replace(/ stance$/i, ""), 30),
    divisions: [...new Set(divisions)],
    division,
    record,
    summary: sum
      ? {
          ko_wins: num(sum["ko-wins"]),
          dec_wins: num(sum["dec-wins"]),
          ko_losses: num(sum["ko-losses"]),
          dec_losses: num(sum["dec-losses"]),
        }
      : null,
    fights,
    flags,
  };
}
