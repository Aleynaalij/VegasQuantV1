import test from "node:test";
import assert from "node:assert/strict";
import { clientErrorReport } from "../src/lib/client-error-report";
import { POST } from "../src/app/api/client-error/route";

test("client error report keeps the path only and caps every field", () => {
  const e = new Error("x".repeat(500));
  e.stack = ["Error: boom", "  at a (a.js:1:1)", "  at b (b.js:2:2)", "  at c (c.js:3:3)", "  at d (d.js:4:4)"].join("\n");
  const r = clientErrorReport("section:Props", Object.assign(e, { digest: "abc" }), "/matchups/ten-det?token=secret#frag");
  assert.equal(r.path, "/matchups/ten-det");
  assert.equal(r.message.length, 300);
  assert.equal(r.digest, "abc");
  assert.deepEqual(r.stack, ["at a (a.js:1:1)", "at b (b.js:2:2)", "at c (c.js:3:3)"]);
  // A thrown non-Error still produces a report.
  assert.equal(clientErrorReport("page", "plain", "/nfl").message, "plain");
  assert.equal(clientErrorReport("page", undefined, "/nfl").message, "unknown");
});

test("client-error endpoint logs one re-shaped line and ignores junk", async () => {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
  try {
    const ok = await POST(new Request("http://x/api/client-error", { method: "POST", body: JSON.stringify({ where: "page", message: "boom", path: "/nfl?x=1", stack: ["at a"], extra: "dropped" }) }));
    assert.equal(ok.status, 204);
    assert.equal((await POST(new Request("http://x/api/client-error", { method: "POST", body: "not json" }))).status, 204);
    assert.equal((await POST(new Request("http://x/api/client-error", { method: "POST", body: "y".repeat(5000) }))).status, 204);
  } finally {
    console.error = original;
  }
  assert.equal(lines.length, 1);
  const logged = JSON.parse(lines[0].replace(/^client-error /, ""));
  assert.deepEqual(logged, { where: "page", message: "boom", path: "/nfl", stack: ["at a"] });
});

test("malformed client error posts are ignored, never a server error", async () => {
  const errors: string[] = [];
  const original = console.error;
  console.error = (m: string) => errors.push(m);
  try {
    for (const body of ["null", "[]", "7", '"x"', '{"message":{"toString":null},"where":{},"path":[],"stack":[{}]}']) {
      const res = await POST(new Request("http://x/api/client-error", { method: "POST", body }));
      assert.equal(res.status, 204, body);
    }
  } finally {
    console.error = original;
  }
  // The object body is logged with fallbacks; the non-object bodies log nothing.
  assert.equal(errors.length, 1);
  assert.match(errors[0], /"where":"unknown","message":"unknown"/);
});
