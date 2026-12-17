import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { openInventoryLab } from "../scripts/night/inventory-lab";
import {
  inventory,
  receive,
  compare,
  reconcileInventory,
  type Fetch,
} from "../scripts/night/inventory";

const day = "2026-12-18";
const event = (id: string, date = "2026-12-19T00:00:00Z", home = "H" + id) => ({
  id,
  date,
  season: { type: 2 },
  competitions: [
    {
      competitors: [
        { homeAway: "home", team: { displayName: home, abbreviation: home } },
        {
          homeAway: "away",
          team: { displayName: "Visitor", abbreviation: "V" + id },
        },
      ],
    },
  ],
});
function fetchRow(events: unknown[], slate = day): Fetch {
  return {
    fetchId: randomUUID(),
    slate,
    fetchedAt: new Date().toISOString(),
    board: { events },
    coverage: { complete: true, total: events.length, more: false },
  };
}

test("Inventory • Eastern regular-season filter, DST, duplicate IDs, invalid and partial responses", () => {
  const date = "2026-03-08";
  const row = fetchRow(
    [
      event("1", "2026-03-08T04:59:59Z"),
      event("02", "2026-03-08T05:00:00Z"),
      event("3", "2026-03-09T03:59:59Z"),
      event("4", "2026-03-09T04:00:00Z"),
      { ...event("5", "2026-03-08T19:00:00Z"), season: { type: 1 } },
    ],
    date,
  );
  assert.deepEqual(inventory(row).ids, ["02", "3"]);
  assert.equal(inventory(row).incomplete, false);
  for (const coverage of [
    null,
    { complete: true, total: 5, more: true },
    { complete: true, total: 6, more: false },
    { complete: false, total: 5, more: false },
  ]) {
    assert.ok(inventory({ ...row, coverage }).incomplete);
  }
  for (const events of [
    [event("1"), event("1")],
    [{ id: "bogus" }],
    [{ ...event("1"), competitions: [] }],
    [event("1", undefined, "TBD")],
  ]) {
    assert.ok(inventory(fetchRow(events)).incomplete);
  }
});

test("Inventory • disposable real ingestion, independent commit images, gaps, drops and reversals", async (t) => {
  const lab = await openInventoryLab();
  t.after(() => lab.close());
  const first = fetchRow([event("101"), event("102")]);
  const next = fetchRow([event("199", "2026-12-19T18:00:00Z")], "2026-12-19");
  const run = await lab.record([first, next]);
  const a = await lab.read();
  const r = a.receipts.find((r) => r.fetchId === first.fetchId)!;
  const s = a.images.find((s) => s.fetchId === first.fetchId)!;
  assert.equal(a.receipts.length, 2);
  assert.ok(a.receipts.every((x) => x.runId === run && x.committedAt));
  assert.equal(r.fetchedAt, first.fetchedAt);
  assert.equal(s.committedAt, r.committedAt);
  assert.deepEqual(
    s.fixtures.map((x) => x.id),
    ["101", "102"],
  );
  assert.equal(compare(r, s).status, "MATCH");
  assert.equal(compare(r, { ...s, runId: randomUUID() }).status, "UNKNOWN");
  assert.equal(compare({ ...r, committedAt: null }, s).status, "UNKNOWN");
  assert.equal(
    compare({ ...r, fetchedAt: "2099-01-01T00:00:00Z" }, s).status,
    "UNKNOWN",
  );
  await assert.rejects(lab.record([first]), /duplicate key/);
  assert.equal((await lab.read()).receipts.length, 2);

  // Independent stored-side substitution with unchanged count.
  const wrong = {
    ...s,
    fixtures: [s.fixtures[0], { ...s.fixtures[1], id: "103" }],
  };
  assert.deepEqual(compare(r, wrong), {
    status: "CONFLICT",
    missing: ["102"],
    extra: ["103"],
  });

  // The middle fetch has the same IDs but a new tipoff. Neither the return
  // to A nor a missing B receipt can turn this sequence into a clean match.
  const b = fetchRow([event("101", "2026-12-19T01:00:00Z"), event("102")]);
  await lab.record([b]);
  const c = fetchRow([event("102"), event("101")]);
  await lab.record([c]);
  const history = await lab.read();
  const sequence = [first.fetchId, b.fetchId, c.fetchId];
  const receipts = history.receipts.filter((x) => x.slate === day);
  const images = history.images.filter((x) => x.slate === day);
  assert.equal(receipts.length, 3);
  assert.deepEqual(
    images.find((x) => x.fetchId === first.fetchId),
    s,
  );
  assert.equal(reconcileInventory(day, sequence, receipts, images), "CHANGED");
  assert.equal(
    reconcileInventory(
      day,
      sequence,
      receipts.filter((x) => x.fetchId !== b.fetchId),
      images,
    ),
    "UNKNOWN",
  );
  assert.equal(
    reconcileInventory(day, sequence, receipts, [s, wrong, images[2]]),
    "UNKNOWN",
  );

  // An earlier stored fixture can conceal a drop. The raw event remains
  // recorded even though the actual TBD guard skips the new input.
  const dropped = fetchRow([event("101"), event("102", undefined, "TBD")]);
  await lab.record([dropped]);
  const after = await lab.read();
  const d = after.receipts.find((x) => x.fetchId === dropped.fetchId)!;
  const stored = after.images.find((x) => x.fetchId === dropped.fetchId)!;
  assert.deepEqual(
    d.ids,
    stored.fixtures.map((x) => x.id),
  );
  assert.deepEqual(d.dropped, ["102"]);
  assert.equal(compare(d, stored).status, "UNKNOWN");

  // A real drop plus a stale extra game yields identical counts in PostgreSQL.
  const swapped = fetchRow([event("101"), event("103", undefined, "TBD")]);
  await lab.record([swapped]);
  const swap = await lab.read();
  const source = swap.receipts.find((x) => x.fetchId === swapped.fetchId)!;
  const image = swap.images.find((x) => x.fetchId === swapped.fetchId)!;
  assert.equal(source.ids.length, image.fixtures.length);
  assert.deepEqual(compare(source, image), {
    status: "UNKNOWN",
    missing: ["103"],
    extra: ["102"],
  });

  // Failed response still has a receipt. No empty-slate inference.
  let calls = 0;
  const failed = await receive(day, async () => {
    calls++;
    throw Error("network failure");
  });
  assert.equal(calls, 1);
  await lab.record([failed]);
  const final = await lab.read();
  assert.equal(
    final.receipts.find((x) => x.fetchId === failed.fetchId)?.incomplete,
    true,
  );
  assert.equal(final.receipts.length, 7);
});

test("Inventory • game leaves the Eastern slate and returns, overlapping daily boards cannot certify it", async (t) => {
  const lab = await openInventoryLab();
  t.after(() => lab.close());
  const sequence: string[] = [];
  for (const time of ["04:59", "05:00", "04:59"]) {
    const f = fetchRow([event("201"), event("202", `2026-12-19T${time}:00Z`)]);
    sequence.push(f.fetchId);
    await lab.record([f]);
  }
  const { receipts, images } = await lab.read();
  assert.deepEqual(
    sequence.map((id) => receipts.find((r) => r.fetchId === id)?.ids),
    [["201", "202"], ["201"], ["201", "202"]],
  );
  for (const r of receipts)
    assert.equal(
      compare(r, images.find((s) => s.fetchId === r.fetchId)!).status,
      "MATCH",
    );
  assert.equal(reconcileInventory(day, sequence, receipts, images), "CHANGED");
  const original = fetchRow([
    event("201"),
    event("202", "2026-12-19T04:59:00Z"),
  ]);
  const overlap = fetchRow(
    [event("202", "2026-12-19T05:00:00Z", "TBD")],
    "2026-12-19",
  );
  await lab.record([original, overlap]);
  const after = await lab.read();
  const receipt = after.receipts.find((x) => x.fetchId === original.fetchId)!;
  assert.equal(
    compare(receipt, after.images.find((x) => x.fetchId === original.fetchId)!)
      .status,
    "UNKNOWN",
  );
});
