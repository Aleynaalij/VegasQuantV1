import assert from "node:assert/strict";
import test from "node:test";
import { competitionResearchAccess } from "../src/lib/competition-research-access";

const auth = {
  data: { user: { id: "member", email_confirmed_at: "2026-12-29T12:00:00Z" } },
  error: null,
};
const envelope = {
  version: 1,
  sport: "soccer",
  generated_at: "2026-12-30T12:00:00Z",
  access: true,
  games: [],
  markets: [],
  selections: [],
  facts: [],
  results: [],
};
const read = (data: unknown, error: unknown = null) => async () => ({ data, error });

test("competition report denies missing/invalid token and unconfirmed email without reading membership", async () => {
  const never = async () => { assert.fail("protected RPC must not run"); };
  assert.equal(await competitionResearchAccess(undefined, never, never), 401);
  assert.equal(await competitionResearchAccess("invalid", read(null, { status: 401, code: "bad_jwt" }), never), 401);
  assert.equal(await competitionResearchAccess("expired", read(null, { status: 400, code: "session_expired" }), never), 401);
  assert.equal(await competitionResearchAccess("token", read({ user: { id: "member", email_confirmed_at: null } }), never), 401);
});

test("competition report fails closed on authentication failure and recovers", async () => {
  let calls = 0;
  const membership = async () => { calls++; return { data: envelope, error: null }; };
  assert.equal(await competitionResearchAccess("token", read(null, { status: 503 }), membership), 503);
  assert.equal(await competitionResearchAccess("token", read(null, { name: "AuthRetryableFetchError" }), membership), 503);
  assert.equal(await competitionResearchAccess("token", read(null), membership), 503);
  assert.equal(calls, 0);
  assert.equal(await competitionResearchAccess("token", async () => auth, membership), 200);
  assert.equal(calls, 1);
});

test("only a valid explicit membership denial is locked; malformed and upstream failures are retryable", async () => {
  const probe = (membership: Parameters<typeof competitionResearchAccess>[2]) =>
    competitionResearchAccess("token", async () => auth, membership);
  assert.equal(await probe(read({ ...envelope, access: false })), 403);
  for (const data of [
    null,
    { ...envelope, access: undefined },
    { ...envelope, access: "true" },
    { ...envelope, sport: "nba" },
    { ...envelope, version: 2 },
    { ...envelope, generated_at: "invalid" },
    { ...envelope, games: null },
    { access: false },
  ]) {
    assert.equal(await probe(read(data)), 503);
  }
  assert.equal(await probe(read(envelope, { code: "57014", message: "statement timeout" })), 503);
  assert.equal(await probe(read(null, { code: "42501", message: "RPC permission denied" })), 503);
  assert.equal(await probe(async () => { throw new Error("fetch failed"); }), 503);
  assert.equal(await probe(read(envelope)), 200);
});
