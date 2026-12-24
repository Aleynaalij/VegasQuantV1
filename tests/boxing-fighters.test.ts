import test from "node:test";
import assert from "node:assert/strict";
import {
  BOXER,
  BOXING,
  boutDivision,
  reviewedBoutDivision,
  boxerCard,
  commonsPhoto,
  fighterIndex,
  fighterTodo,
  foldName,
  pickBoxer,
  RECHECK,
  REFRESH,
  wikiUrl,
} from "../src/lib/boxing-fighters";
import { boxerProfile, divisionOf, isoDate, plain } from "../src/lib/boxing-wiki";
import { booksView, divisionChips, featuredIndex, fighterFacts } from "../src/lib/boxing-read";
import type { MarketBoard } from "../src/lib/ufc-odds";

// Synthetic fighters, entities, articles and files only (same layouts as real Wikipedia pages).
const NOW = Date.parse("2030-03-02T20:00:00Z");
const claim = (id: string) => ({ mainsnak: { datavalue: { value: { id } } }, rank: "normal" });
const entity = (
  id: string,
  label: string,
  o: { occ?: string[]; sport?: string[]; file?: string; alias?: string[]; p31?: string[]; wiki?: string } = {},
) => ({
  id,
  labels: { en: { value: label } },
  aliases: { en: (o.alias ?? []).map((value) => ({ value })) },
  descriptions: { en: { value: "synthetic boxer" } },
  sitelinks: o.wiki ? { enwiki: { title: o.wiki } } : {},
  claims: {
    P31: (o.p31 ?? ["Q5"]).map(claim),
    P106: (o.occ ?? [BOXER]).map(claim),
    P641: (o.sport ?? []).map(claim),
    ...(o.file ? { P18: [{ mainsnak: { datavalue: { value: o.file } }, rank: "normal" }] } : {}),
  },
});
const ents = (...e: ReturnType<typeof entity>[]) => ({
  entities: Object.fromEntries(e.map((x) => [x.id, x])),
});

test("pickBoxer: one exact-name fighter with an article or photo", () => {
  const m = pickBoxer(
    "Tomás Vexley",
    ents(
      entity("Q101", "Tomas Vexley", { wiki: "Tomas Vexley (boxer)" }),
      entity("Q102", "Tomas Vexley Sr.", { file: "Other.jpg" }),
      entity("Q103", "Tomas Vexley", { occ: ["Q82955"], file: "Politician.jpg" }),
    ),
  );
  assert.deepEqual(m, {
    ok: true,
    id: "Q101",
    label: "Tomas Vexley",
    description: "synthetic boxer",
    file: null,
    wiki: "Tomas Vexley (boxer)",
  });
  const k = pickBoxer("Kid Ardent", ents(entity("Q104", "Jonah Ardent", { occ: ["Q11296761"], alias: ["Kid Ardent"], file: "A.jpg" })));
  assert.equal(k.ok && k.file, "A.jpg");
  assert.equal(pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { sport: [BOXING], occ: [], wiki: "Ray Quill" }))).ok, true);
});

test("pickBoxer refuses ambiguous, empty, non-human and unknown names", () => {
  const two = pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { wiki: "A" }), entity("Q2", "Ray Quill", { wiki: "B" })));
  assert.deepEqual(two, { ok: false, reason: "More than one fighter with this name" });
  assert.deepEqual(pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill"))), {
    ok: false,
    reason: "No Wikipedia article or photo",
  });
  assert.equal(pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { p31: ["Q1004"], wiki: "A" }))).ok, false);
  assert.equal(pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { occ: ["Q33999"], wiki: "A" }))).ok, false);
  assert.equal(pickBoxer("Ray Quill", ents()).ok, false);
  assert.equal(pickBoxer("Ray Quill", null).ok, false);
  const bad = pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { file: "a]].jpg", wiki: "x|y" })));
  assert.deepEqual(bad, { ok: false, reason: "No Wikipedia article or photo" });
});

// Layout 1: a plain Infobox boxer, a summary and a record table, attributes on some cells.
const ARTICLE_A = `{{short description|Synthetic boxer}}
{{Infobox boxer
|name=Tomas Vexley
|nickname={{plainlist|
*The Lantern
*Tom}}
|birth_date={{Birth date and age|1995|04|07|df=y}}
|birth_place=[[Exampleton]], Testland
|height=5 ft 10 in<ref name=s>Tale of the tape.</ref>
|weight=[[Super featherweight]]
|reach=71 in<ref name=s/>
|stance=[[Southpaw stance|Southpaw]]
|total=12
|wins=11
|KO=6
|losses=1
}}
'''Tomas Vexley''' is a synthetic boxer.
==Professional career==
Text.
==Professional boxing record==
{{BoxingRecordSummary
|draws=
|nc=
|ko-wins=6
|dec-wins=5
|ko-losses=0
|dec-losses=1
}}
{|class=wikitable style=text-align:center
|-
!{{abbr|No.|Number}}
!Result
!Record
!Opponent
!Type
!Round, time
!Date
!Location
!Notes
|-
|12
|{{yes2}}Win
|11–1
|align=left|[[Ray Quill (boxer)|Ray Quill]]
|UD
|12
|14 Mar 2029
|align=left|{{small|[[Big Arena]], Exampleton}}
|align=left|{{small|Won [[List of champions#Super featherweight|WBA super-featherweight title]]}}
|-
|11
|{{yes2}}Win
|10–1
|align=left|Cy Dorn
|TKO
|9 (12), {{small|2:15}}
|10 May 2028
|align=left|{{small|Hall, Testville}}
|align=left|
|-
|10
|{{no2}}Loss
|9–1
|align=left|[[Eli Fane]]
|{{abbr|SD|Split decision}}
|10
|[[Some event|21 Sep 2027]]
|align=left|{{small|Dome, Testville}}
|align=left|
|}
==Personal life==
More text.`;

// Layout 2: the boxer infobox embedded in an Infobox person, nowrap records, style= attributes,
// US-style dates, and a separate MMA record section that must be ignored.
const ARTICLE_B = `{{Infobox person
| name = Zoe Marr
| birth_date = {{birth date and age|1990|10|9}}
| module = {{Infobox boxer|embed = yes
| height = 5 ft 6 in
| reach = 65+1/2 in
| weight = {{plainlist|
* [[Bantamweight]]
* [[Featherweight]]
* [[Light welterweight]]
}}
| stance = [[Orthodox stance|Orthodox]]
| total = 6
| wins = 5
| KO = 3
| losses = 0
| draws = 1
}}
}}
==Professional boxing record==
{{BoxingRecordSummary
|draws=1
|ko-wins=3
|dec-wins=2
|ko-losses=0
|dec-losses=0
}}
{|class="wikitable" style="text-align:center"
|-
!{{abbr|No.|Number}}
!Result
!Record
!Opponent
!Type
!Round, time
!Date
!Location
!Notes
|-
|6
|{{yes2}}Win
|{{nowrap|5–0–1}}
|align=left|Ana Bell
|MD
|12
|Aug 21, 2029
|align=left|{{small|Casino, Sample City}}
|style="text-align:left;"|{{small|Retained WBA, WBO female featherweight titles}}
|-
|5
|{{Draw2}}Draw
|{{nowrap|4–0–1}}
|align=left|Gus Hart
|SD
|10
|May 30, 2029
|align=left|{{small|Coliseum, Sample City}}
|style="text-align:left;"|
|}
==Mixed martial arts record==
{|class="wikitable"
|-
!Res.
!Record
!Opponent
|-
|Loss
|0–1
|Someone Else
|}`;

test("boxerProfile reads a plain boxer infobox, summary and record table", () => {
  const p = boxerProfile(ARTICLE_A)!;
  assert.equal(p.nickname, "The Lantern");
  assert.equal(p.born, "1995-04-07");
  assert.equal(p.from, "Exampleton, Testland");
  assert.equal(p.height, "5 ft 10 in");
  assert.equal(p.reach, "71 in");
  assert.equal(p.reach_in, 71);
  assert.equal(p.stance, "Southpaw");
  assert.deepEqual(p.divisions, ["Super featherweight"]);
  assert.equal(p.division, "Super featherweight");
  assert.deepEqual(p.record, { wins: 11, losses: 1, draws: 0, nc: 0, ko: 6 });
  assert.deepEqual(p.summary, { ko_wins: 6, dec_wins: 5, ko_losses: 0, dec_losses: 1 });
  assert.deepEqual(p.flags, []);
  assert.equal(p.fights.length, 3);
  assert.deepEqual(p.fights[0], {
    no: 12,
    result: "W",
    record: "11–1",
    opponent: "Ray Quill",
    method: "UD",
    round: 12,
    scheduled: null,
    clock: null,
    date: "2029-03-14",
    location: "Big Arena, Exampleton",
    notes: "Won WBA super-featherweight title",
  });
  assert.equal(p.fights[1].method, "TKO");
  assert.equal(p.fights[1].round, 9);
  assert.equal(p.fights[1].scheduled, 12);
  assert.equal(p.fights[1].clock, "2:15");
  assert.equal(p.fights[2].result, "L");
  assert.equal(p.fights[2].method, "SD");
  assert.equal(p.fights[2].date, "2027-09-21");
});

test("boxerProfile reads an embedded infobox and ignores the MMA record", () => {
  const p = boxerProfile(ARTICLE_B)!;
  assert.equal(p.born, "1990-10-09");
  assert.equal(p.reach_in, 65.5);
  assert.deepEqual(p.divisions, ["Bantamweight", "Featherweight", "Super lightweight"]);
  // Several divisions listed: the latest title fight decides.
  assert.equal(p.division, "Featherweight");
  assert.deepEqual(p.record, { wins: 5, losses: 0, draws: 1, nc: 0, ko: 3 });
  assert.deepEqual(
    p.fights.map((f) => [f.result, f.opponent, f.record, f.date]),
    [
      ["W", "Ana Bell", "5–0–1", "2029-08-21"],
      ["D", "Gus Hart", "4–0–1", "2029-05-30"],
    ],
  );
});

test("boxerProfile flags a record the infobox and table disagree on, and refuses junk", () => {
  const stale = ARTICLE_A.replace("|wins=11", "|wins=10");
  const p = boxerProfile(stale)!;
  assert.deepEqual(p.flags, ["record_mismatch"]);
  assert.equal(p.record?.wins, 11); // the table's newer figure
  assert.equal(p.record?.ko, null); // the infobox KO count no longer matches the wins
  assert.equal(boxerProfile("Just some text about a person."), null);
  assert.equal(boxerProfile(null), null);
  assert.equal(boxerProfile(42), null);
});

test("wikitext helpers: plain text, dates and divisions", () => {
  assert.equal(plain("[[A (b)|A]] {{small|x}}<ref>r</ref> ''y''"), "A x y");
  assert.equal(isoDate("Aug 21, 2029"), "2029-08-21");
  assert.equal(isoDate("4 Jan 2030"), "2030-01-04");
  assert.equal(isoDate("sometime"), null);
  assert.equal(divisionOf("Won IBF junior-lightweight title"), "Super lightweight");
  assert.equal(divisionOf("WBC light-heavyweight title"), "Light heavyweight");
  assert.equal(divisionOf("Heavyweight and cruiserweight"), null);
  assert.equal(divisionOf(null), null);
});

test("fighterTodo: new and stale-none lookups, and due refreshes of approved fighters", () => {
  const iso = (ms: number) => new Date(NOW - ms).toISOString();
  const names = ["Ana Bell", "Ána  Bell", "Cy Dorn", "Eli Fane", "Gus Hart", "Ivy Jun", "", 5];
  const known = [
    { name_key: "cy dorn", status: "approved", checked_at: iso(REFRESH + 1), wikidata_id: "Q7", wiki_title: "Cy Dorn" },
    { name_key: "eli fane", status: "none", checked_at: iso(RECHECK + 1) },
    { name_key: "gus hart", status: "none", checked_at: iso(1000) },
    { name_key: "ivy jun", status: "approved", checked_at: iso(1000), wikidata_id: "Q8", wiki_title: "Ivy Jun" },
  ];
  assert.deepEqual(fighterTodo(names, known, NOW, { lookup: 10, refresh: 10 }), {
    lookup: ["Ana Bell", "Eli Fane"],
    refresh: [{ name: "Cy Dorn", name_key: "cy dorn", wikidata_id: "Q7", wiki_title: "Cy Dorn" }],
  });
  assert.deepEqual(fighterTodo(names, known, NOW, { lookup: 1, refresh: 0 }).lookup, ["Ana Bell"]);
  assert.deepEqual(fighterTodo(null, null, NOW, { lookup: 5, refresh: 5 }), { lookup: [], refresh: [] });
});

const info = (meta: Record<string, string>, over: Record<string, unknown> = {}) => ({
  query: {
    pages: {
      "9": {
        imageinfo: [
          {
            thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/S.jpg/256px-S.jpg?utm_source=x",
            descriptionurl: "https://commons.wikimedia.org/wiki/File:S.jpg",
            mime: "image/jpeg",
            extmetadata: Object.fromEntries(Object.entries(meta).map(([k, value]) => [k, { value }])),
            ...over,
          },
        ],
      },
    },
  },
});

test("commonsPhoto: free licences with credit only, tracking stripped", () => {
  const p = commonsPhoto(
    info({
      LicenseShortName: "CC BY-SA 4.0",
      LicenseUrl: "http://creativecommons.org/licenses/by-sa/4.0",
      Artist: '<a href="//commons.wikimedia.org/wiki/User:Synth">Synth &amp; Co</a>',
      Restrictions: "personality",
    }),
  );
  assert.deepEqual(p, {
    ok: true,
    photo: {
      file_page: "https://commons.wikimedia.org/wiki/File:S.jpg",
      thumb_url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/S.jpg/256px-S.jpg",
      license: "CC BY-SA 4.0",
      license_url: "https://creativecommons.org/licenses/by-sa/4.0",
      author: "Synth & Co",
      restrictions: "personality",
    },
  });
  assert.equal(commonsPhoto(info({ LicenseShortName: "Public domain" })).ok, true);
  for (const lic of ["CC BY 2.5", "CC BY-SA 2.5", "CC BY-SA 3.0 de", "CC BY 2.0"])
    assert.equal(commonsPhoto(info({ LicenseShortName: lic, Artist: "X" })).ok, true, lic);
  for (const lic of ["CC BY-NC-SA 4.0", "CC BY-ND 4.0", "Fair use", "CC BY 3.5"])
    assert.equal(commonsPhoto(info({ LicenseShortName: lic, Artist: "X" })).ok, false, lic);
  assert.equal(commonsPhoto(info({ LicenseShortName: "CC BY 4.0" })).ok, false);
  assert.equal(
    commonsPhoto(info({ LicenseShortName: "CC BY 4.0", Artist: "X" }, { thumburl: "https://evil.example/x.jpg" })).ok,
    false,
  );
  assert.equal(commonsPhoto({ query: { pages: { "-1": { missing: "" } } } }).ok, false);
});

test("fighterIndex + boxerCard: an approved profile becomes the UFC-style fighter card", () => {
  const idx = fighterIndex([
    {
      name: "Tomás Vexley",
      wiki_title: "Tomas Vexley (boxer)",
      wiki_url: wikiUrl("Tomas Vexley (boxer)"),
      profile: boxerProfile(ARTICLE_A),
      thumb_url: "https://upload.wikimedia.org/x/T.jpg",
      file_page: "https://commons.wikimedia.org/wiki/File:T.jpg",
      license: "CC BY 4.0",
      license_url: "https://creativecommons.org/licenses/by/4.0",
      author: "Synth",
    },
    { name: "Bad Host", thumb_url: "https://evil.example/z.jpg", file_page: "x", license: "CC0", wiki_url: "https://evil.example/" },
    "junk",
  ]);
  assert.equal(idx.get("tomas vexley")?.wiki_url, "https://en.wikipedia.org/wiki/Tomas_Vexley_(boxer)");
  assert.equal(idx.get("bad host")?.photo, null);
  assert.equal(idx.get("bad host")?.wiki_url, null);
  const f = boxerCard("Tomas Vexley", idx, NOW);
  assert.equal(f.record, "11-1-0");
  assert.equal(f.age, 34);
  assert.equal(f.weight, "Super featherweight");
  assert.equal(f.headshot, "https://upload.wikimedia.org/x/T.jpg");
  assert.equal(f.history.length, 3);
  assert.deepEqual(
    f.history.map((h) => [h.result, h.method, h.title]),
    [
      ["W", "dec", true],
      ["W", "ko", false],
      ["L", "dec", false],
    ],
  );
  assert.deepEqual(f.finish, {
    wins: 11,
    losses: 1,
    winBy: { ko: 6, sub: 0, dec: 5, other: 0 },
    lossBy: { ko: 0, sub: 0, dec: 1, other: 0 },
  });
  // Unknown fighter: name only, initials on the desk.
  const u = boxerCard("Nobody Known", idx, NOW);
  assert.deepEqual([u.record, u.headshot, u.history.length, u.finish], ["", null, 0, null]);
  assert.equal(boutDivision(f, u), "Super featherweight");
});


test("Dubai reviewed bout class overrides the career division only for the exact pair and event", () => {
  const unprofiled = boxerCard("Unknown", new Map(), NOW);
  const wrong = { ...unprofiled, weight: "Light flyweight" };
  const at = "2026-12-24T19:00:00Z";
  const pairs = [
    ["Yokasta Valle", "Brook Sibrian", "Minimumweight"],
    ["Craig Morgan", "Jahmal Harvey", "Lightweight"],
    ["Mikaela Mayer", "Chantelle Cameron", "Super welterweight"],
  ];
  const divisions = pairs.map(([home, away, expected]) => {
    const bout = { home, away, starts_at: at };
    assert.equal(boutDivision(wrong, unprofiled, bout), expected);
    assert.equal(boutDivision(unprofiled, wrong, { ...bout, home: away.toUpperCase(), away: home }), expected);
    assert.match(reviewedBoutDivision(bout)?.source ?? "", /^https:\/\/www\.mostvaluablepromotions\.com\//);
    assert.equal(boutDivision(wrong, wrong, { ...bout, away: "Replacement Fighter" }), null);
    assert.equal(reviewedBoutDivision({ ...bout, starts_at: "2026-12-25T05:00:00Z" }), null);
    return boutDivision(wrong, wrong, bout);
  });
  assert.deepEqual(divisionChips(divisions), ["Minimumweight", "Lightweight", "Super welterweight"]);
  assert.equal(wrong.weight, "Light flyweight");
  const unrelated = { home: "Other A", away: "Other B", starts_at: at };
  // Date alone does not identify a Dubai event; retain unrelated behavior.
  assert.equal(boutDivision(wrong, unprofiled, unrelated), "Light flyweight");
  assert.equal(boutDivision(wrong, wrong, unrelated), "Light flyweight");
  assert.equal(boutDivision(wrong, unprofiled, { ...unrelated, starts_at: "2027-01-01T00:00:00Z" }), "Light flyweight");
});

const board = (market: string, rows: { label: string; point?: number; fair: number | null }[]): MarketBoard => ({
  market,
  label: market,
  books: ["A", "B"],
  observedAt: new Date(NOW).toISOString(),
  rows: rows.map((r) => ({
    key: r.label,
    label: r.label,
    point: r.point ?? null,
    best: { price: -110, books: ["A"] },
    prices: [],
    fair: r.fair,
    value: null,
  })),
});

test("the read: books' view from the boards and record facts", () => {
  const boards = [
    board("h2h", [
      { label: "Tomas Vexley", fair: 0.62 },
      { label: "Ray Quill", fair: 0.38 },
    ]),
    board("fight_distance", [
      { label: "Yes", fair: 0.41 },
      { label: "No", fair: 0.59 },
    ]),
    board("total_rounds", [
      { label: "Over", point: 9.5, fair: 0.47 },
      { label: "Under", point: 9.5, fair: 0.53 },
    ]),
  ];
  assert.deepEqual(booksView(boards, "Tomas Vexley", "Ray Quill"), {
    win: [0.62, 0.38],
    distance: 0.41,
    rounds: { point: 9.5, over: 0.47 },
  });
  assert.equal(booksView([], "A", "B"), null);
  const idx = fighterIndex([{ name: "Tomas Vexley", profile: boxerProfile(ARTICLE_A) }]);
  const a = boxerCard("Tomas Vexley", idx, NOW);
  const b = boxerCard("Ray Quill", idx, NOW);
  assert.deepEqual(fighterFacts(a, b, NOW), ["55% of wins by KO", "Won 2 of last 3", "11 months since last fight"]);
  assert.deepEqual(fighterFacts(b, a, NOW), []);
  assert.deepEqual(divisionChips(["Heavyweight", null, "Flyweight", "Heavyweight"]), ["Flyweight", "Heavyweight"]);
  // The featured fight is the one we know most about.
  assert.equal(
    featuredIndex([
      { a: b, b, start: "2030-03-02T23:00:00Z", markets: 3 },
      { a, b, start: "2030-03-02T21:00:00Z", markets: 1 },
    ]),
    1,
  );
  assert.equal(foldName("Zoë  Marr"), "zoe marr");
});

test("Commons v2 accepts one attributed page and still rejects unsafe assets", () => {
  const v1 = info({ LicenseShortName: "CC BY 3.0", Artist: "Synthetic photographer" });
  const page = v1.query.pages["9"];
  const v2 = (...pages: unknown[]) => ({ query: { pages } });
  assert.equal(commonsPhoto(v2(page)).ok, true);
  assert.deepEqual(commonsPhoto(v2(page)), commonsPhoto(v1));
  for (const bad of [
    v2(), v2(page, page), v2({ ...page, missing: true }),
    v2(info({ LicenseShortName: "CC BY 3.0" }).query.pages["9"]),
    v2(info({ LicenseShortName: "CC BY-NC 4.0", Artist: "X" }).query.pages["9"]),
    v2(info({ LicenseShortName: "CC BY-ND 4.0", Artist: "X" }).query.pages["9"]),
    v2(info({ LicenseShortName: "CC BY 3.0", Artist: "X" }, { thumburl: "https://example.test/portrait.jpg" }).query.pages["9"]),
  ]) assert.equal(commonsPhoto(bad).ok, false);
});
