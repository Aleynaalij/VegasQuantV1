import { exercise } from "./window-fixtures";
import { historicalBrief } from "./history";
async function run() {
  console.log("RETAINED NOVEMBER ARCHIVE (read-only)");
  console.log(historicalBrief().brief);
  console.log("SYNTHETIC OBSERVATIONS (isolated)");
  const cases = await exercise();
  console.log(JSON.stringify(cases, null, 2));
  // Labels are fixture truth, independent of the statuses under evaluation.
  const scored = cases.filter((c) => c.scenario !== "incomplete");
  const expected = (c: (typeof cases)[number]) =>
    c.scenario === "recovered" || c.scenario === "absent";
  console.log(
    JSON.stringify({
      syntheticCheckpoints: cases.length * 4,
      verifiedCheckpoints: cases.reduce((n, c) => n + c.covered, 0),
      evaluatedSlates: scored.length,
      falseMissAlarms: scored.filter((c) => !expected(c) && c.confirmedAt)
        .length,
      undetectedMisses: scored.filter((c) => expected(c) && !c.confirmedAt)
        .length,
      detectionSeconds: scored.filter(expected).map((c) => c.detectionSeconds),
    }),
  );
}
run().catch(() => {
  console.error("Observation replay failed");
  process.exitCode = 1;
});
