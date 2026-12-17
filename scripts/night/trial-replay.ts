import { contracts } from "./proof";
import { week } from "./trial-fixtures";
async function run() {
  console.log("APPROVED SOURCES • contract audit only, no live reads");
  for (const [source, required] of Object.entries(contracts))
    console.log(source, "unknown • requires", required);
  console.log(
    "SYNTHETIC WEEK • disposable authority keys and synthetic receipts",
  );
  console.log(JSON.stringify(await week(), null, 2));
}
run().catch(() => {
  console.error("Trial replay failed");
  process.exitCode = 1;
});
