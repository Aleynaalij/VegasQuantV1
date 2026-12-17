// Test-only source authorities. No hosted credentials or trusted real issuers.
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { sample } from "./window-fixtures";
import { capture } from "./archive";
import {
  contracts,
  manifest,
  sources,
  projection,
  type Source,
  type Snapshot,
  type Seals,
} from "./proof";
import { digest } from "./observe";
import { Trial, type Ports } from "./trial";
import { points } from "./window";

export function lab() {
  const keys = {} as Record<Source, KeyObject>;
  const privateKeys = {} as Record<Source, KeyObject>;
  for (const s of sources) {
    const pair = generateKeyPairSync("ed25519");
    keys[s] = pair.publicKey;
    privateKeys[s] = pair.privateKey;
  }
  const trust = { lane: "synthetic" as const, keys };
  function issue(
    snapshot: Snapshot,
    due: string,
    changes: Partial<Record<Source, Record<string, unknown>>> = {},
  ) {
    const r = capture.parse(snapshot);
    const seals: Seals = {};
    for (const source of sources) {
      const records = projection(r, source);
      const body = manifest.parse({
        source,
        contract: contracts[source],
        slate: r.slate,
        jobId: r.jobId,
        due,
        checkedAt: r.checkedAt,
        through: due,
        total:
          source === "eligibility"
            ? r.eligibleGames
            : source === "schedule"
              ? 1
              : records.length,
        pages: 1,
        complete: true,
        filtered: false,
        deleted: false,
        hash: digest(records),
        ...changes[source],
      });
      seals[source] = {
        body,
        signature: sign(
          null,
          Buffer.from(JSON.stringify(body)),
          privateKeys[source],
        ).toString("base64"),
      };
    }
    return seals;
  }
  function ports(
    snapshot: Snapshot,
    due: string,
    changes?: Parameters<typeof issue>[2],
  ): Ports {
    const seals = issue(snapshot, due, changes);
    const original = structuredClone(snapshot);
    return {
      isolated: () => true,
      readOnly: () => true,
      read: async () => ({ rows: [{ snapshot }], seals }),
      originals: async () => [{ snapshot: original }],
    };
  }
  return { trust, issue, ports };
}

// A labeled synthetic week spanning the Eastern spring clock change.
export async function week() {
  const source = lab();
  const trial = new Trial(":memory:", "2026-03-06", source.trust);
  const truth = [
    "on time",
    "recovered",
    "gap",
    "absent",
    "duplicate",
    "on time",
    "on time",
  ];
  try {
    for (const [n, scenario] of truth.entries()) {
      const day = "2026-03-" + String(n + 6).padStart(2, "0");
      for (const [point, time] of Object.entries(points)) {
        const due = day + "T" + time + "Z";
        const post =
          point === "first" || scenario === "absent"
            ? undefined
            : scenario === "recovered" || scenario === "gap"
              ? point === "close"
                ? "15:55:00"
                : undefined
              : "15:20:02";
        const row = sample(time.slice(0, 6) + "02", post, day);
        if (scenario === "duplicate" && post) {
          row.posts.push({ ...row.posts[0], id: "b".repeat(64) });
          row.postCount = 2;
        }
        const hidden = scenario === "gap" && point === "deadline";
        await trial.observe(
          source.ports(row, due, hidden ? { posts: { filtered: true } } : {}),
          () => day + "T" + time.slice(0, 6) + "05Z",
        );
      }
    }
    const r = await trial.replay("2026-03-12T16:06:00Z");
    const eligible = r.slates.filter((_, i) => truth[i] !== "gap");
    const expected = truth.flatMap((label) =>
      label === "recovered" || label === "absent"
        ? ["miss"]
        : label === "duplicate"
          ? ["duplicate"]
          : label === "gap"
            ? []
            : ["none"],
    );
    const actual = eligible.map((x) =>
      x.detectionSeconds !== null
        ? "miss"
        : x.outcome === "duplicate"
          ? "duplicate"
          : "none",
    );
    return {
      evidenceThresholdMet: r.evidenceThresholdMet,
      lane: r.lane,
      stop: r.stop,
      covered: r.covered,
      unknown: r.unknown,
      eligibleVerified: r.eligibleVerified,
      falseAlarms: actual.filter((v, i) => v !== "none" && v !== expected[i])
        .length,
      missedIncidents: expected.filter(
        (v, i) => v !== "none" && v !== actual[i],
      ).length,
      slates: r.slates,
    };
  } finally {
    trial.close();
  }
}
