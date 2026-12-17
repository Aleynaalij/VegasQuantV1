import { z } from "zod";
import { randomUUID } from "node:crypto";
import { micros } from "./archive";

const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
});
const event = z.object({
  id: z.string().regex(/^\d+$/),
  date: z.iso.datetime({ offset: true }),
  season: z.object({ type: z.number().int().positive() }),
});
const side = z.object({
  homeAway: z.enum(["home", "away"]),
  team: z.object({
    displayName: z.string().trim().min(1),
    abbreviation: z.string().trim().min(1),
  }),
});
const matchup = z.object({
  competitions: z
    .array(
      z.object({
        competitors: z.array(side).length(2),
        timeValid: z.boolean().optional(),
      }),
    )
    .min(1),
});

export type Fetch = {
  fetchId: string;
  slate: string;
  fetchedAt: string;
  board: unknown;
  // Must come from independently checked response coverage, never games.length.
  coverage: { complete: boolean; total: number; more: boolean } | null;
};
// Each response gets its own ID and completion clock, even on transport
// failure. The caller supplies the existing daily read, never a fresh retry.
export async function receive(
  slate: string,
  read: () => Promise<Pick<Fetch, "board" | "coverage">>,
): Promise<Fetch> {
  z.iso.date().parse(slate);
  const fetchId = randomUUID();
  const result = await Promise.resolve()
    .then(read)
    .catch(() => ({ board: null, coverage: null }));
  return {
    fetchId,
    slate,
    fetchedAt: new Date().toISOString(),
    board: result.board,
    coverage: result.coverage,
  };
}
export type Fixture = {
  id: string;
  tipoff: string;
  away: string;
  home: string;
};

// Run on each original daily response BEFORE merging days, parsing games or
// deduplicating observation fingerprints. Missing proof never implies empty.
export function inventory(f: Fetch) {
  z.iso.date().parse(f.slate);
  z.uuid().parse(f.fetchId);
  if (!Number.isSafeInteger(micros(f.fetchedAt)))
    throw Error("Invalid fetch time");
  const data = z.object({ events: z.array(z.unknown()) }).safeParse(f.board);
  const events = data.success ? data.data.events : [];
  const ids: string[] = [],
    fixtures: Fixture[] = [],
    dropped: string[] = [];
  const seen = new Set<string>();
  let invalid = 0,
    duplicates = 0;
  for (const raw of events) {
    const item = event.safeParse(raw);
    if (!item.success) {
      invalid++;
      continue;
    }
    const { id, date, season } = item.data;
    if (seen.has(id)) duplicates++;
    seen.add(id);
    if (season.type !== 2 || eastern.format(Date.parse(date)) !== f.slate)
      continue;
    ids.push(id);
    const match = matchup.safeParse(raw);
    const competition = match.data?.competitions[0];
    const home = competition?.competitors.find(
      (x) => x.homeAway === "home",
    )?.team;
    const away = competition?.competitors.find(
      (x) => x.homeAway === "away",
    )?.team;
    if (
      !home ||
      !away ||
      competition?.timeValid === false ||
      [
        home.abbreviation,
        away.abbreviation,
        home.displayName,
        away.displayName,
      ].some((x) => x.toUpperCase() === "TBD")
    ) {
      dropped.push(id);
      continue;
    }
    fixtures.push({
      id,
      tipoff: new Date(date).toISOString(),
      away: away.abbreviation,
      home: home.abbreviation,
    });
  }
  const incomplete =
    !data.success ||
    f.coverage?.complete !== true ||
    f.coverage.more !== false ||
    f.coverage.total !== events.length ||
    invalid > 0 ||
    duplicates > 0 ||
    dropped.length > 0;
  return {
    fetchId: f.fetchId,
    slate: f.slate,
    fetchedAt: f.fetchedAt,
    ids: ids.sort(),
    fixtures: fixtures.sort(order),
    coverage: f.coverage,
    rawCount: events.length,
    invalid,
    duplicates,
    dropped: dropped.sort(),
    incomplete,
  };
}
const order = (a: Fixture, b: Fixture) => a.id.localeCompare(b.id);
export type Receipt = ReturnType<typeof inventory> & {
  runId: string;
  committedAt: string | null;
};
export type Stored = {
  runId: string;
  fetchId: string;
  slate: string;
  committedAt: string | null;
  fixtures: Fixture[];
};

function signature(rows: Fixture[]) {
  return JSON.stringify(
    [...rows].sort(order).map((x) => [x.id, x.tipoff, x.away, x.home]),
  );
}
// The verifier gets a separately selected database image for the same commit.
export function compare(receipt: Receipt, stored: Stored) {
  const expected = new Set(receipt.ids);
  const actual = new Set(stored.fixtures.map((x) => x.id));
  const missing = [...expected].filter((id) => !actual.has(id));
  const extra = [...actual].filter((id) => !expected.has(id));
  const bound =
    z.uuid().safeParse(receipt.runId).success &&
    z.uuid().safeParse(receipt.fetchId).success &&
    receipt.runId === stored.runId &&
    receipt.fetchId === stored.fetchId &&
    receipt.slate === stored.slate &&
    receipt.committedAt !== null &&
    receipt.committedAt === stored.committedAt &&
    micros(receipt.committedAt) >= micros(receipt.fetchedAt);
  const complete =
    bound &&
    !receipt.incomplete &&
    receipt.coverage?.complete === true &&
    receipt.coverage.more === false &&
    receipt.coverage.total === receipt.rawCount &&
    receipt.rawCount >= receipt.ids.length &&
    new Set(receipt.fixtures.map((x) => x.id)).size === expected.size &&
    !receipt.invalid &&
    !receipt.duplicates &&
    !receipt.dropped.length &&
    expected.size > 0 &&
    expected.size === receipt.ids.length &&
    actual.size === stored.fixtures.length &&
    receipt.fixtures.length === expected.size &&
    receipt.fixtures.every(
      (x) =>
        /^\d+$/.test(x.id) &&
        expected.has(x.id) &&
        Number.isFinite(Date.parse(x.tipoff)) &&
        eastern.format(Date.parse(x.tipoff)) === receipt.slate,
    );
  const status = !complete
    ? "UNKNOWN"
    : missing.length ||
        extra.length ||
        signature(receipt.fixtures) !== signature(stored.fixtures)
      ? "CONFLICT"
      : "MATCH";
  return { status, missing, extra } as const;
}

// The expected sequence must be supplied by the fetch log, not reconstructed
// from whichever receipts survived. A later match cannot clear an earlier gap.
export function reconcileInventory(
  slate: string,
  expected: string[],
  receipts: Receipt[],
  images: Stored[],
) {
  if (
    !expected.length ||
    new Set(expected).size !== expected.length ||
    receipts.length !== expected.length ||
    images.length !== expected.length
  )
    return "UNKNOWN";
  let previous = "",
    last = -Infinity,
    lastCommit = -Infinity;
  for (const id of expected) {
    const r = receipts.find((x) => x.fetchId === id),
      s = images.find((x) => x.fetchId === id);
    if (!r || !s || r.slate !== slate || micros(r.fetchedAt) < last)
      return "UNKNOWN";
    const verdict = compare(r, s).status;
    if (verdict !== "MATCH") return verdict;
    const commit = micros(r.committedAt!);
    if (commit < lastCommit) return "UNKNOWN";
    lastCommit = commit;
    const next = signature(r.fixtures);
    if (previous && previous !== next) return "CHANGED";
    previous = next;
    last = micros(r.fetchedAt);
  }
  return "MATCH";
}
