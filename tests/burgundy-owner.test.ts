import assert from "node:assert/strict";
import { test } from "node:test";
import {
  burgundyOwnerConfigured,
  burgundyOwnerResponse,
} from "../src/lib/burgundy-owner-policy";
import { createBurgundyOwnerSelection } from "../src/lib/burgundy-owner-selection";

const owner = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const sid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const host = "https://vegasquant.app";
const env = {
  VERCEL_ENV: "production",
  VQ_BURGUNDY_OWNER_PREVIEW: "1",
  VQ_BURGUNDY_OWNER_ID: owner,
  HOME2_PRODUCTION: "default",
  HOME2_OWNER_IDS: member,
  NEXT_PUBLIC_SUPABASE_URL: "https://uowearboulykfcwnuirn.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
};
const token = (extra = {}) =>
  `e30.${Buffer.from(
    JSON.stringify({
      sub: owner,
      session_id: sid,
      aal: "aal2",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...extra,
    }),
  ).toString("base64url")}.fixture`;
const req = (t = "", origin = host, domain = host) =>
  new Request(domain + "/api/consumer/burgundy-owner?eligible=true", {
    method: "POST",
    headers: { Origin: origin, Authorization: `Bearer ${t}` },
  });
const auth = (async () =>
  Response.json({
    id: owner,
    email_confirmed_at: "2026-01-01T12:00:00Z",
    is_anonymous: false,
  })) as typeof fetch;
const never = async () => {
  assert.fail("unexpected read");
};

test("Burgundy owner config is separate, strictly one identity and dark outside production", async () => {
  assert.equal(burgundyOwnerConfigured(env), true);
  for (const patch of [
    { VQ_BURGUNDY_OWNER_PREVIEW: undefined },
    { VQ_BURGUNDY_OWNER_ID: undefined },
    { VQ_BURGUNDY_OWNER_ID: owner + "," + member },
    { VERCEL_ENV: "preview" },
    { VQ_DESIGN_FIXTURES: "1" },
    { VQ_COMBINED_STAGE_BUILD: "1" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://invalid.supabase.co" },
  ]) {
    const changed = { ...env, ...patch };
    assert.equal(burgundyOwnerConfigured(changed), false);
    const res = await burgundyOwnerResponse(
      req(token()),
      changed,
      never,
      never,
    );
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { enabled: false });
  }
});

test("same-origin live MFA owner only; no policy response is cacheable", async () => {
  let count = 0;
  const reply = await burgundyOwnerResponse(
    req(token()),
    env,
    async (user, session) => {
      assert.equal(user, owner);
      assert.equal(session, sid);
      ++count;
      return true;
    },
    auth,
  );
  assert.deepEqual(await reply.json(), { enabled: true });
  assert.equal(reply.headers.get("Cache-Control"), "private, no-store");
  assert.equal(reply.headers.get("Vary"), "Authorization, Origin");
  assert.equal(count, 1);
});

test("non-owner, no token, AAL1, expired and other origins fail before the session RPC", async () => {
  for (const input of [
    req(),
    req(token({ sub: member })),
    req(token({ aal: "aal1" })),
    req(token({ exp: 2 })),
    req(token(), "https://another.example"),
    req(token(), "https://preview.vercel.app", "https://preview.vercel.app"),
  ]) {
    const reply = await burgundyOwnerResponse(input, env, never, never);
    assert.equal(reply.status, 403);
    assert.deepEqual(await reply.json(), { enabled: false });
  }
});

test("revoked session, failed session read and failed Auth all stay dark", async () => {
  for (const live of [
    async () => false,
    async () => {
      throw Error("unavailable");
    },
  ]) {
    const reply = await burgundyOwnerResponse(req(token()), env, live, auth);
    assert.equal(reply.status, 403);
    assert.deepEqual(await reply.json(), { enabled: false });
  }
  const denied = (async () =>
    new Response(null, { status: 401 })) as typeof fetch;
  const res = await burgundyOwnerResponse(req(token()), env, never, denied);
  assert.equal(res.status, 403);
});

test("account switch invalidates late owner answer; ignores generic eligible response and local expiry", async () => {
  let view = false;
  let calls = 0;
  let answer!: (value: Response) => void;
  const ownerAnswer = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  const fetchStub = (async () =>
    ++calls === 1
      ? ownerAnswer
      : Response.json({ eligible: true })) as typeof fetch;
  const check = createBurgundyOwnerSelection(
    (on) => {
      view = on;
    },
    fetchStub,
    () => 5000,
  );
  const pending = check.check("old", 40);
  check.clear();
  await check.check("new", 40);
  answer(Response.json({ enabled: true }));
  await pending;
  assert.equal(view, false);
  await check.check("expired", 4);
  assert.equal(calls, 2);
  assert.equal(view, false);
  check.dispose();
});

test("confirmed presentation clears on logout and a failed refresh", async () => {
  let view = false,
    count = 0;
  const fetchStub = (async () =>
    ++count === 1
      ? Response.json({ enabled: true })
      : new Response(null, { status: 403 })) as typeof fetch;
  const check = createBurgundyOwnerSelection(
    (on) => {
      view = on;
    },
    fetchStub,
    () => 2000,
  );
  await check.check("owner", 40);
  assert.equal(view, true);
  await check.check("owner", 40);
  assert.equal(view, false);
  check.clear();
  assert.equal(view, false);
  check.dispose();
});
