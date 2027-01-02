import test from "node:test";
import assert from "node:assert/strict";
import { canonicalGameSlug, gameHubPath } from "../src/lib/game-hub-path";
import { recoveryDesk } from "../src/lib/sports";
import { boxingBoard, BOXING_SEEN_MAX_AGE } from "../src/lib/use-boxing";
import { productPages } from "../src/lib/product-pages";

test("D1: aliases resolve only inside the provider event and known team pair", () => {
  for (const [slug, payload_slug] of [
    ["chi-ott-401891811", "ott-chi-401891811"],
    ["uofo-bay-401909757", "cofo-bay-401909757"],
    ["pane-kenn-401926791", "rhdt-kenn-401926791"],
  ]) {
    const [a, b, provider_id] = payload_slug.split("-");
    const row = { slug, provider_id, payload_slug };
    assert.equal(canonicalGameSlug(slug, row), slug);
    assert.equal(canonicalGameSlug(payload_slug, row), slug);
    assert.equal(canonicalGameSlug([b, a, provider_id].join("-"), row), slug);
    assert.equal(canonicalGameSlug("wrong-team-" + provider_id, row), null);
    assert.equal(canonicalGameSlug(a + "-" + b + "-123", row), null);
  }
});
test("D7: normalize safe separators, reject path and reserved tokens, recover on a real desk", () => {
  assert.equal(
    gameHubPath("nhl", " OTT_CHI--401891811 "),
    "/nhl/games/ott-chi-401891811",
  );
  for (const sport of ["nba", "nhl", "nfl", "ncaab"] as const) {
    for (const bad of ["../escape", "", "undefined", "%2f", "a?tab=b"])
      assert.equal(gameHubPath(sport, bad), "/" + sport);
    assert.equal(recoveryDesk("/game/" + sport + "/bad").home, "/" + sport);
  }
  for (const desk of ["boxing", "soccer", "ufc"])
    assert.equal(recoveryDesk("/" + desk + "/missing").home, "/" + desk);
});
test("D2: only a current individual observation can assert a live fight", () => {
  const now = Date.parse("2026-12-20T15:00Z");
  const bout = {
    id: "123",
    away: "A",
    home: "B",
    live: true,
    starts_at: new Date(now - 3600000).toISOString(),
  };
  const check = (age: number) =>
    boxingBoard(
      [{ ...bout, seen_at: new Date(now - age).toISOString() }],
      now,
    )[0]?.live;
  assert.equal(check(BOXING_SEEN_MAX_AGE - 1), true);
  assert.equal(check(BOXING_SEEN_MAX_AGE), false);
  assert.equal(check(-1), undefined);
  assert.deepEqual(boxingBoard([{ ...bout, seen_at: "bad" }], now), []);
  assert.deepEqual(
    boxingBoard(
      [
        {
          ...bout,
          starts_at: "2026-12-20T04:00Z",
          seen_at: "2026-12-20T03:51Z",
        },
      ],
      now,
    ),
    [],
  );
});
test("D18: public terms and privacy describe current behavior", () => {
  const copy = JSON.stringify([productPages.terms, productPages.privacy]);
  assert.doesNotMatch(
    copy,
    /launch requirements|before release|legal review|being prepared|App Store submission/i,
  );
  assert.match(copy, /Account deletion/);
  assert.match(copy, /Stripe Identity/);
});

// Synthetic checkout only: intercept every fetch, including the service-role catalog read.
// Any attempted order, Stripe request or other endpoint is a test failure, never a real call.
async function checkoutFixture(
  body: unknown,
  membership: { payload: unknown; status: number },
  expected: number,
  expectedCalls: string[],
) {
  const keys = {
    BILLING_ENABLED: "true",
    STRIPE_MODE: "test",
    STRIPE_SECRET_KEY: "sk_test_fixture",
    STRIPE_WEBHOOK_SECRET: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    APP_URL: "https://example.test",
  };
  const env = { ...process.env };
  const fetch = globalThis.fetch;
  const calls: string[] = [];
  try {
    Object.assign(process.env, keys);
    globalThis.fetch = async (input) => {
      const path = new URL(
        input instanceof Request ? input.url : String(input),
      ).pathname;
      calls.push(path);
      if (path.endsWith("/user"))
        return Response.json({ id: "fixture", email_confirmed_at: "2026-01-01" });
      if (path.endsWith("/age_verification_status"))
        return Response.json({ required: true, verified: true });
      if (path.endsWith("/billing_catalog_v2"))
        return Response.json([{ plan: "monthly", amount: 999, recurring: true, expires_at: null }]);
      if (path.endsWith("/membership_status"))
        return Response.json(membership.payload, { status: membership.status });
      throw new Error("unexpected API: " + path);
    };
    // Install the fetch trap before importing the route; no external service may be called.
    const { POST } = await import("../src/app/api/checkout/route");
    const response = await POST(
      new Request("https://example.test/api/checkout", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { origin: "https://example.test", authorization: "Bearer synthetic" },
      }),
    );
    assert.equal(response.status, expected, await response.text());
    assert.deepEqual(calls, expectedCalls);
  } finally {
    globalThis.fetch = fetch;
    for (const key of Object.keys(keys)) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  }
}

const authReads = ["/auth/v1/user", "/rest/v1/rpc/age_verification_status"];
const catalogReads = [...authReads, "/rest/v1/rpc/billing_catalog_v2"];

test("D4: failed and malformed entitlement checks stop before any billing mutation", async () => {
  for (const [payload, status, expected] of [
    [{ message: "offline" }, 500, 503],
    [null, 200, 503],
    [{ allowed: false }, 200, 503],
    [{ admin_account: false }, 200, 503],
    [{ allowed: "false", admin_account: false }, 200, 503],
    [{ allowed: false, admin_account: "false" }, 200, 503],
    [{ allowed: true, admin_account: false }, 200, 409],
    [{ allowed: false, admin_account: true }, 200, 409],
  ] as const) {
    // Valid current public quote, not the old plan-only fixture: the test must reach entitlement.
    await checkoutFixture(
      { plan: "monthly", amount: 999 },
      { payload, status },
      expected,
      [...catalogReads, "/rest/v1/rpc/membership_status"],
    );
  }
});

test("D4 pricing negatives: missing or invalid confirmed amount stops before catalog; stale amount or retired plan stops before entitlement/order", async () => {
  const denied = { payload: { allowed: false, admin_account: false }, status: 200 };
  for (const body of [
    { plan: "monthly" },
    { plan: "monthly", amount: "999" },
    { plan: "monthly", amount: 9.99 },
    { plan: "monthly", amount: 0 },
    { plan: "unknown", amount: 999 },
  ]) await checkoutFixture(body, denied, 400, authReads);
  await checkoutFixture({ plan: "monthly", amount: 500 }, denied, 409, catalogReads);
  await checkoutFixture({ plan: "full", amount: 2000 }, denied, 409, catalogReads);
});
