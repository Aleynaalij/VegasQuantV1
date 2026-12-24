import test from "node:test";
import assert from "node:assert/strict";
import {
  boxingSchedule,
  headlines,
  directory,
  ufcCalendar,
  ufcResults,
} from "../src/lib/combat-coverage";
import { fighterTodo, fighterIndex } from "../src/lib/boxing-fighters";
import { withReviewedPortraits } from "../src/lib/boxing-portraits";
const now = Date.parse("2026-12-21T10:00Z");
test("boxing separates event dates from book times, including across New Year", () => {
  const raw =
    '"dateModified":"2026-12-20T22:00Z"<h2>Full schedule:</h2><h3>Dec. 18: Old</h3><li>Aa vs. Bb</li><h3>Jan. 2: Tokyo</h3><li><b>Title fight:</b> Alpha vs. Beta, 12 rounds</li><li>Gamma vs. TBA</li><h3>Feb. 30: Bad</h3><li>Alpha vs. Beta</li>';
  assert.deepEqual(
    boxingSchedule(raw, now).map((i) => [i.date, i.title, i.detail]),
    [["2027-01-02", "Alpha vs. Beta", "Tokyo"]],
  );
  assert.deepEqual(boxingSchedule(raw, now + 40 * 86400000), []);
});
test("news accepts only dated publisher links, no markup or article body", () => {
  const item = (host: string, date: string) =>
    `<item><title><![CDATA[Boxing & MMA]]></title><link>https://${host}/article</link><category>Results</category><pubDate>${date}</pubDate><description>ignored</description></item>`;
  const data = headlines(
    item("example.org", "2026-12-20") +
      item("example.org.invalid", "2026-12-20") +
      item("example.org", "2026-12-25") +
      item("example.org", "2026-09-21"),
    "Desk",
    "example.org",
    now,
  );
  assert.deepEqual(data, [
    {
      title: "Boxing & MMA",
      date: "2026-12-20T00:00:00.000Z",
      detail: "Desk · Results",
      url: "https://example.org/article",
    },
  ]);
});
test("profile directory pins story links to ESPN", () => {
  const path = "/boxing/story/_/id/123/biography-boxing-record-fights-more";
  assert.deepEqual(
    directory(
      `<a href="${path}"><b>Boxer</b></a><a href="https://other.example${path}">Fake</a>`,
    ),
    [{ title: "Boxer", url: "https://www.espn.com" + path }],
  );
});
test("UFC omits past dates, unconfirmed winners and pre-fight flags", () => {
  assert.equal(
    ufcCalendar(
      {
        leagues: [
          {
            calendar: [
              { label: "old", startDate: "2026-12-19" },
              { label: "next", startDate: "2027-01-02" },
            ],
          },
        ],
      },
      now,
    ).length,
    1,
  );
  const event = (state: string, win: boolean) => ({
    events: [
      {
        id: "123",
        date: "2026-12-18T23:00Z",
        competitions: [
          {
            id: "32",
            status: { type: { state } },
            competitors: ["1", "2"].map((id) => ({
              id,
              winner: win && id === "1",
              athlete: { id, displayName: "Fighter " + id },
            })),
          },
        ],
      },
    ],
  });
  assert.equal(ufcResults(event("pre", true), now).length, 0);
  assert.equal(ufcResults(event("post", false), now).length, 0);
  assert.equal(
    ufcResults(event("post", true), now)[0]?.title,
    "Fighter 1 def. Fighter 2",
  );
});
test("only approved off-board records are refreshed and the job stays bounded", () => {
  const known = ["approved", "rejected", "none", "pending", "approved"].map(
    (status, i) => ({
      status,
      name_key: "test " + i,
      wikidata_id: "Q" + i,
      wiki_title: "Test " + i,
      checked_at: "2026-12-10",
    }),
  );
  const todo = fighterTodo([], known, now, { refresh: 1, lookup: 8 });
  assert.deepEqual(todo.lookup, []);
  assert.deepEqual(
    todo.refresh.map((r) => r.wiki_title),
    ["Test 0"],
  );
  assert.equal(
    fighterTodo([], known, now, { refresh: 8, lookup: 8 }).refresh.length,
    2,
  );
});
test("Davis and Haney credits require exact approved articles", () => {
  const names = ["Gervonta Davis", "Devin Haney"];
  const fighters = withReviewedPortraits(
    fighterIndex(
      names.map((name) => ({
        name,
        wiki_title: name,
        wiki_url: "https://en.wikipedia.org/wiki/" + name.replace(" ", "_"),
      })),
    ),
  );
  assert.equal(fighters.get("gervonta davis")?.photo?.author, "SlothyHiggins");
  assert.equal(fighters.get("devin haney")?.photo?.license, "CC BY 3.0");
});

test("Dubai calendar reflects the promoter replacement, deduplicates both names and keeps other dates", () => {
  const prefix = '"dateModified":"2026-12-23T22:00Z"<h2>Full schedule:</h2><h3>Dec. 24: Dubai, UAE</h3>';
  const old = "<li>Nelvie Tiafack vs. Seun Salami, 8 rounds</li>";
  const current = "<li>Nelvie Tiafack vs. Sergio Sarabia, 8 rounds</li>";
  const other = "<li>Errol Zimmerman vs. Alistair Overeem</li>";
  const future = "<h3>Jan. 2: Tokyo</h3>" + old;
  for (const body of [old, current, old + current, current + old]) {
    const items = boxingSchedule(prefix + body + other + future, Date.parse("2026-12-24T11:00Z"));
    assert.deepEqual(items.map((i) => [i.title, i.date]), [
      ["Nelvie Tiafack vs. Sergio Sarabia", "2026-12-24"],
      ["Errol Zimmerman vs. Alistair Overeem", "2026-12-24"],
      ["Nelvie Tiafack vs. Seun Salami", "2027-01-02"],
    ]);
    assert.equal(items[0].url, "https://www.mostvaluablepromotions.com/event/paul-vs-doumbe/");
  }
});
