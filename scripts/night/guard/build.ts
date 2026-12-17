// Build a self-contained preview outside the application and its deployment root.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { readPreviewPublicationIntelligence } from "../../../src/lib/nba-publication-intelligence-preview";

async function build() {
  if (process.env.VQ_PUBLICATION_PREVIEW_LIVE_ENABLED === "true")
    throw Error("Fixture build only");
  // No client, credentials or network needed. Ship just the reviewed fixture fields.
  const { fixtures, live } = await readPreviewPublicationIntelligence(
    {} as never,
  );
  if (
    live ||
    fixtures.length !== 3 ||
    fixtures.some((x) => x.source !== "fixture")
  )
    throw Error("Invalid fixture source");
  const root = mkdtempSync(join(tmpdir(), "nba-guard-"));
  const output = join(root, ".vercel/output");
  const dir = join(output, "functions/admin/operations.func");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  function save(file: string, data: unknown) {
    writeFileSync(file, JSON.stringify(data) + "\n", { flag: "wx" });
  }
  save(join(output, "config.json"), { version: 3 });
  save(join(dir, ".vc-config.json"), {
    runtime: "nodejs22.x",
    handler: "index.js",
    launcherType: "Nodejs",
    shouldAddHelpers: false,
  });
  save(
    join(dir, "fixtures.json"),
    fixtures.map(({ slate, checkedAt, status, reason }) => ({
      slate,
      checkedAt,
      status,
      reason,
    })),
  );
  const { outputText } = ts.transpileModule(
    readFileSync("scripts/night/guard/handler.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  writeFileSync(join(dir, "index.js"), outputText, { flag: "wx" });
  console.log(root);
}
void build();
