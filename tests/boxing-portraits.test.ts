import assert from "node:assert/strict";
import test from "node:test";
import { fighterIndex, foldName } from "../src/lib/boxing-fighters";
import { withReviewedPortraits } from "../src/lib/boxing-portraits";

const jake = { name: "Jake Paul", wiki_title: "Jake Paul", wiki_url: "https://en.wikipedia.org/wiki/Jake_Paul" };

test("portraits require the approved name, title and matching article", () => {
  assert.equal(withReviewedPortraits(new Map()).size, 0);
  for (const change of [{ wiki_title: null }, { wiki_url: null }, { wiki_url: jake.wiki_url + "_other" }, { name: "Jake-Paul" }]) {
    const rows = fighterIndex([{ ...jake, ...change }]);
    assert.equal([...withReviewedPortraits(rows).values()][0].photo, null);
  }
});

test("reviewed photos carry credits and never override the feed", () => {
  const rows = fighterIndex([
    jake,
    { name: "Cedric Doumbe", wiki_title: "Cédric Doumbé", wiki_url: "https://en.wikipedia.org/wiki/C%C3%A9dric_Doumb%C3%A9" },
    { name: "Amanda Serrano", wiki_title: "Amanda Serrano", wiki_url: "https://en.wikipedia.org/wiki/Amanda_Serrano" },
  ]);
  const shown = withReviewedPortraits(rows);
  assert.equal(shown.size, 3);
  for (const [key, f] of shown) {
    assert.equal(rows.get(key)?.photo, null);
    assert.ok(f.photo?.author && f.photo.license);
    assert.ok(f.photo.file_page.startsWith("https://commons.wikimedia.org/wiki/File:"));
    assert.ok(f.photo.license_url?.startsWith("https://creativecommons.org/"));
    assert.ok(["thumb.wikimedia.org", "upload.wikimedia.org"].includes(new URL(f.photo.thumb_url).hostname));
  }
  const key = foldName(jake.name);
  const supplied = fighterIndex([{ ...jake, thumb_url: "https://upload.wikimedia.org/example.jpg", file_page: "https://commons.wikimedia.org/wiki/File:Example.jpg", license: "CC0" }]);
  assert.ok(supplied.get(key)?.photo);
  assert.equal(withReviewedPortraits(supplied).get(key), supplied.get(key));
});
