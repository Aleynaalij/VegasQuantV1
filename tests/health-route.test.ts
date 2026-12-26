import test from "node:test";
import assert from "node:assert/strict";

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

import { GET } from "../src/app/api/health/route";

// Each case starts past the route's ten-second reuse window, so no result leaks between cases.
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
async function freshGET() {
  clock += 11000;
  return GET;
}
test.after(() => {
  Date.now = realNow;
});

async function withFetch(impl: () => Response | Promise<Response>, run: (calls: () => number) => Promise<void>) {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => (calls++, impl())) as typeof fetch;
  try {
    await run(() => calls);
  } finally {
    globalThis.fetch = real;
  }
}

test("healthy only when the database returns a real row; never cached", async () => {
  await withFetch(() => json([{ updated_at: "2026-12-26T10:53:04Z" }]), async () => {
    const res = await (await freshGET())();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.database, "ok");
  });
});

test("a database that is down, refusing, empty or slow is a 503 with a reason, never ok", async () => {
  const timeout = () => {
    const e = new Error("timed out");
    e.name = "TimeoutError";
    throw e;
  };
  for (const [impl, reason] of [
    [() => json({ message: "down" }, 503), "database answered 503"],
    [() => json({ code: "42501" }, 401), "database answered 401"],
    [() => json([]), "database returned no row"],
    [() => json([{}]), "database returned no row"],
    [() => new Response("<html>"), "database returned no row"],
    [timeout, "database timed out"],
    [() => Promise.reject(new TypeError("fetch failed")), "database unreachable"],
  ] as const)
    await withFetch(impl as () => Response, async () => {
      const res = await (await freshGET())();
      assert.equal(res.status, 503, reason);
      assert.equal(res.headers.get("cache-control"), "no-store");
      const body = await res.json();
      assert.equal(body.status, "down");
      assert.equal(body.reason, reason);
    });
});

test("polls within ten seconds share one database read", async () => {
  await withFetch(() => json([{ updated_at: "x" }]), async (calls) => {
    const GET = await freshGET();
    await Promise.all([GET(), GET(), GET()]);
    await GET();
    assert.equal(calls(), 1);
  });
});
