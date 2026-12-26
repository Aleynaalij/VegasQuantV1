import test from "node:test";
import assert from "node:assert/strict";
import { probe } from "../scripts/operations/db-probe.mjs";

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const fake = (site: Response | Error, db: () => Response | Error) =>
  (async (url: string) => {
    const r = String(url).includes("/rest/v1/") ? db() : site;
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;

test("healthy: the site answers and the database returns a real row", async () => {
  const out = await probe(fake(new Response("ok"), () => json([{ updated_at: "2026-12-26T10:53:04Z" }])));
  assert.match(out, /^ok: site 200, database row 2026-12-26T10:53:04Z/);
});

test("a database that is down, refusing, or silently empty never looks healthy", async () => {
  const site = () => new Response("ok");
  for (const [db, why] of [
    [() => new Error("timeout"), /timeout/],
    [() => json({ message: "down" }, 503), /database answered 503/],
    [() => json({ code: "42501" }, 401), /database answered 401/],
    [() => json([]), /no row/],
    [() => json([{}]), /no row/],
    [() => new Response("<html>"), /not JSON/],
  ] as const)
    await assert.rejects(probe(fake(site(), db as () => Response)), why);
});

test("a site that is down fails the probe even if the database answers", async () => {
  await assert.rejects(
    probe(fake(new Response("err", { status: 500 }), () => json([{ updated_at: "x" }]))),
    /site answered 500/,
  );
});
