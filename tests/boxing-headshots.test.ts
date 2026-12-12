import test from "node:test";
import assert from "node:assert/strict";
import {
  BOXER,
  BOXING,
  commonsPhoto,
  foldName,
  headshotIndex,
  headshotTodo,
  pickBoxer,
  RECHECK,
} from "../src/lib/boxing-headshots";

// Synthetic fighters, entities and files only.
const claim = (id: string) => ({
  mainsnak: { datavalue: { value: { id } } },
  rank: "normal",
});
const entity = (
  id: string,
  label: string,
  opts: { occ?: string[]; sport?: string[]; file?: string; alias?: string[]; p31?: string[] } = {},
) => ({
  id,
  labels: { en: { value: label } },
  aliases: { en: (opts.alias ?? []).map((value) => ({ value })) },
  descriptions: { en: { value: "synthetic boxer" } },
  claims: {
    P31: (opts.p31 ?? ["Q5"]).map(claim),
    P106: (opts.occ ?? [BOXER]).map(claim),
    P641: (opts.sport ?? []).map(claim),
    ...(opts.file
      ? { P18: [{ mainsnak: { datavalue: { value: opts.file } }, rank: "normal" }] }
      : {}),
  },
});
const ents = (...e: ReturnType<typeof entity>[]) => ({
  entities: Object.fromEntries(e.map((x) => [x.id, x])),
});

test("pickBoxer keeps the one exact-name boxer with a photo", () => {
  const m = pickBoxer(
    "Tomás Vexley",
    ents(
      entity("Q101", "Tomas Vexley", { file: "Vexley 2030.jpg" }),
      entity("Q102", "Tomas Vexley Sr.", { file: "Other.jpg" }),
      entity("Q103", "Tomas Vexley", { occ: ["Q82955"], file: "Politician.jpg" }),
    ),
  );
  assert.deepEqual(m, {
    ok: true,
    id: "Q101",
    label: "Tomas Vexley",
    description: "synthetic boxer",
    file: "Vexley 2030.jpg",
  });
  // Matches on an English alias and on sport=boxing as well.
  const a = pickBoxer(
    "Kid Ardent",
    ents(entity("Q104", "Jonah Ardent", { occ: [], sport: [BOXING], alias: ["Kid Ardent"], file: "A.jpg" })),
  );
  assert.equal(a.ok && a.id, "Q104");
  // Kickboxers and MMA fighters count (PropLine's boxing list carries them); others do not.
  const k = pickBoxer("Lio Brask", ents(entity("Q105", "Lio Brask", { occ: ["Q11296761"], file: "L.jpg" })));
  assert.equal(k.ok && k.id, "Q105");
  const actor = pickBoxer("Lio Brask", ents(entity("Q106", "Lio Brask", { occ: ["Q33999"], file: "L.jpg" })));
  assert.equal(actor.ok, false);
});

test("pickBoxer refuses ambiguous, photo-less, non-human and unknown names", () => {
  const two = pickBoxer(
    "Ray Quill",
    ents(entity("Q1", "Ray Quill", { file: "a.jpg" }), entity("Q2", "Ray Quill", { file: "b.jpg" })),
  );
  assert.deepEqual(two, { ok: false, reason: "More than one fighter with this name" });
  assert.deepEqual(pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill"))), {
    ok: false,
    reason: "Wikidata has no photo",
  });
  assert.equal(
    pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { p31: ["Q1004"], file: "a.jpg" }))).ok,
    false,
  );
  assert.equal(pickBoxer("Ray Quill", ents()).ok, false);
  assert.equal(pickBoxer("Ray Quill", null).ok, false);
  assert.equal(
    pickBoxer("Ray Quill", ents(entity("Q1", "Ray Quill", { file: "a]].jpg" }))).ok,
    false,
  );
});

const info = (meta: Record<string, string>, over: Record<string, unknown> = {}) => ({
  query: {
    pages: {
      "9": {
        title: "File:Synthetic.jpg",
        imageinfo: [
          {
            thumburl:
              "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Synthetic.jpg/256px-Synthetic.jpg?utm_source=x",
            descriptionurl: "https://commons.wikimedia.org/wiki/File:Synthetic.jpg",
            mime: "image/jpeg",
            extmetadata: Object.fromEntries(
              Object.entries(meta).map(([k, value]) => [k, { value }]),
            ),
            ...over,
          },
        ],
      },
    },
  },
});

test("commonsPhoto keeps free licences with credit and strips tracking", () => {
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
      file_page: "https://commons.wikimedia.org/wiki/File:Synthetic.jpg",
      thumb_url:
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Synthetic.jpg/256px-Synthetic.jpg",
      license: "CC BY-SA 4.0",
      license_url: "https://creativecommons.org/licenses/by-sa/4.0",
      author: "Synth & Co",
      restrictions: "personality",
    },
  });
  // Public domain needs no author.
  assert.equal(commonsPhoto(info({ LicenseShortName: "Public domain" })).ok, true);
  assert.equal(commonsPhoto(info({ LicenseShortName: "CC0" })).ok, true);
});

test("commonsPhoto refuses non-free, uncredited, off-host and missing files", () => {
  for (const lic of ["CC BY-NC-SA 4.0", "CC BY-ND 4.0", "Fair use", "All rights reserved"])
    assert.equal(commonsPhoto(info({ LicenseShortName: lic, Artist: "X" })).ok, false, lic);
  assert.equal(commonsPhoto(info({ LicenseShortName: "CC BY 4.0", Artist: "X", NonFree: "true" })).ok, false);
  assert.equal(commonsPhoto(info({ LicenseShortName: "CC BY 4.0" })).ok, false);
  assert.equal(
    commonsPhoto(info({ LicenseShortName: "CC BY 4.0", Artist: "X" }, { thumburl: "https://evil.example/x.jpg" })).ok,
    false,
  );
  assert.equal(
    commonsPhoto(info({ LicenseShortName: "CC BY 4.0", Artist: "X" }, { mime: "image/svg+xml" })).ok,
    false,
  );
  assert.equal(commonsPhoto({ query: { pages: { "-1": { missing: "" } } } }).ok, false);
  assert.equal(commonsPhoto(null).ok, false);
});

test("headshotTodo skips known fighters and rechecks no-match after a week", () => {
  const now = Date.parse("2030-03-02T20:00:00Z");
  const iso = (ms: number) => new Date(now - ms).toISOString();
  const names = ["Ana Bell", "Ána  Bell", "Cy Dorn", "Eli Fane", "Gus Hart", "", 5];
  const known = [
    { name_key: "cy dorn", status: "approved", checked_at: iso(RECHECK * 3) },
    { name_key: "eli fane", status: "none", checked_at: iso(RECHECK + 1) },
    { name_key: "gus hart", status: "none", checked_at: iso(1000) },
  ];
  assert.deepEqual(headshotTodo(names, known, now, 10), ["Ana Bell", "Eli Fane"]);
  assert.deepEqual(headshotTodo(names, known, now, 1), ["Ana Bell"]);
  assert.deepEqual(headshotTodo(null, null, now, 5), []);
});

test("headshotIndex keys approved photos by folded name and drops unsafe rows", () => {
  const ok = {
    name: "Zoë Marr",
    thumb_url: "https://upload.wikimedia.org/x/Z.jpg",
    file_page: "https://commons.wikimedia.org/wiki/File:Z.jpg",
    license: "CC BY 4.0",
    license_url: "https://creativecommons.org/licenses/by/4.0",
    author: "Synth",
  };
  const idx = headshotIndex([
    ok,
    { ...ok, name: "Bad Host", thumb_url: "https://evil.example/z.jpg" },
    { ...ok, name: "Bad Page", file_page: "https://evil.example/File:z" },
    "junk",
  ]);
  assert.deepEqual([...idx.keys()], [foldName("Zoe Marr")]);
  assert.equal(idx.get("zoe marr")?.author, "Synth");
});
