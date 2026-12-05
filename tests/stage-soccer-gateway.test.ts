import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  stageDataGateway,
  stageDataQuery,
} from "../src/lib/stage-data-gateway";
import { stageDataFetch } from "../src/lib/stage-data-client";

const SUPABASE = "https://caynldluziwrzmvuslzg.supabase.co";
const env = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_TARGET_ENV: "atlas-private-access",
  VERCEL_URL: "atlas-review.vercel.app",
  VQ_PRIVATE_ACCESS_PROJECT_REF: "caynldluziwrzmvuslzg",
  VQ_STAGE_BUILD_PROFILE: "combined",
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  BILLING_ENABLED: "false",
  LIVE_SCORES_DISABLED: "1",
  AGE_VERIFICATION_ENABLED: "false",
  VQ_PUBLICATION_PREVIEW_LIVE_ENABLED: "false",
  STAGING_DISCOVERY_PROJECT: "caynldluziwrzmvuslzg",
  STAGING_DISCOVERY_ENABLED: "true",
  STAGING_DISCOVERY_FIXTURES: "false",
  VQ_STAGE_RESEARCH_CONTRACT: "vq-stage-session-v1",
  STAGING_DISCOVERY_LINKED_PUBLICATIONS: "false",
  CONSUMER_UI_ENABLED: "true",
};
const quoteA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const quoteB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const layId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const rpc = (name: string, body: unknown = {}) => ({
  path: `rpc/${name}`,
  query: "",
  method: "POST",
  accept: null,
  body: JSON.stringify(body),
});
const save = (legs: unknown, title: unknown = "Soccer lay") =>
  rpc("create_member_soccer_lay", { p_title: title, p_legs: legs });
const goodLegs = [
  { quote_id: quoteA, side: "over" },
  { quote_id: quoteB, side: "under" },
];
const savedRead = {
  path: "member_prop_lays",
  query:
    "?select=id%2Ctitle%2Clegs%2Cfirst_tipoff%2Ccreated_at&order=created_at.desc&limit=200",
  method: "GET",
  accept: null,
  body: null,
};
const savedDelete = {
  path: "member_prop_lays",
  query: `?id=eq.${layId}`,
  method: "DELETE",
  accept: null,
  body: null,
};

test("soccer gateway admits only the bounded quote, save and own-history shapes", () => {
  assert(stageDataQuery(rpc("current_soccer_lay_quotes")));
  assert(stageDataQuery(save(goodLegs)));
  assert.equal(stageDataQuery(savedRead)?.method, "GET");
  assert.equal(stageDataQuery(savedDelete)?.method, "DELETE");
  for (const bad of [
    rpc("current_soccer_lay_quotes", { p_user: layId }),
    save([goodLegs[0]]),
    save(Array.from({ length: 13 }, () => goodLegs[0])),
    save([goodLegs[0], { ...goodLegs[0] }]),
    save([goodLegs[0], { quote_id: quoteB, side: "push" }]),
    save([goodLegs[0], { quote_id: "not-a-uuid", side: "under" }]),
    save([goodLegs[0], { ...goodLegs[1], user_id: layId }]),
    save("[]"),
    save(goodLegs, ""),
    save(goodLegs, "x".repeat(81)),
    {
      ...save(goodLegs),
      body: JSON.stringify({ p_title: "t", p_legs: goodLegs, p_user: layId }),
    },
    { ...save(goodLegs), query: "?select=*" },
    { ...save(goodLegs), method: "GET" },
    {
      ...savedRead,
      query: savedRead.query.replace("created_at.desc", "created_at.asc"),
    },
    {
      ...savedRead,
      query: savedRead.query.replace("limit=200", "limit=100000"),
    },
    { ...savedRead, query: savedRead.query.replace("legs", "user_id") },
    { ...savedRead, query: savedRead.query + "&user_id=eq." + layId },
    { ...savedRead, query: "" },
    { ...savedRead, body: "{}" },
    { ...savedRead, method: "PATCH" },
    { ...savedRead, method: "POST" },
    { ...savedDelete, query: "?id=gt.00000000-0000-0000-0000-000000000000" },
    { ...savedDelete, query: "?user_id=eq." + layId },
    { ...savedDelete, query: `?id=eq.${layId}&title=eq.x` },
    { ...savedDelete, query: "" },
    { ...savedRead, path: "member_parlays" },
    { ...savedRead, prefer: "count=exact" },
  ])
    assert.equal(stageDataQuery(bad), null, JSON.stringify(bad));
});

test("the real soccer board and saved-lays builders produce admitted shapes through the browser bridge", async () => {
  const seen: unknown[] = [];
  const client = createClient(SUPABASE, "sb_publishable_synthetic", {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: stageDataFetch(SUPABASE, async (url, init) => {
        assert.equal(url, "/staging/discovery/data");
        assert.equal(new Headers(init?.headers).has("authorization"), false);
        const raw = JSON.parse(String(init?.body));
        const admitted = stageDataQuery(raw);
        assert(admitted, JSON.stringify(raw));
        seen.push(admitted);
        return admitted.method === "DELETE"
          ? new Response(null, { status: 204 })
          : Response.json([]);
      }),
    },
  });
  await client.rpc("current_soccer_lay_quotes");
  await client.rpc("create_member_soccer_lay", {
    p_title: "Soccer lay",
    p_legs: goodLegs,
  });
  await client
    .from("member_prop_lays")
    .select("id,title,legs,first_tipoff,created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  const removed = await client
    .from("member_prop_lays")
    .delete()
    .eq("id", layId);
  assert.equal(removed.error, null);
  assert.equal(seen.length, 4);
});

test("soccer gateway forwards with the session token, rechecks eligibility, and fails closed", async (t) => {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => {
    for (const k of Object.keys(process.env))
      if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });
  let gate = true;
  let member = true;
  const upstream: { method: string; path: string; prefer: string | null }[] =
    [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, SUPABASE);
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      "Bearer owner.fixture.token",
    );
    assert.equal(init?.redirect, "error");
    if (url.pathname.endsWith("authorized")) return Response.json(gate);
    if (url.pathname.endsWith("age_verification_status"))
      return Response.json({ synthetic: true, verified: true });
    if (url.pathname.endsWith("membership_status"))
      return Response.json({ allowed: member });
    upstream.push({
      method: init?.method ?? "GET",
      path: url.pathname + url.search,
      prefer: new Headers(init?.headers).get("prefer"),
    });
    if (url.pathname.endsWith("current_soccer_lay_quotes"))
      return Response.json([{ quote_id: quoteA }]);
    if (url.pathname.endsWith("create_member_soccer_lay"))
      return Response.json(layId);
    if (url.pathname.endsWith("member_prop_lays"))
      return init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : Response.json([{ id: layId }]);
    throw Error(url.pathname);
  };
  const call = (body: unknown) =>
    stageDataGateway(
      new NextRequest(
        "https://atlas-review.vercel.app/staging/discovery/data",
        {
          method: "POST",
          headers: {
            cookie: "__Host-vq-private-access=owner.fixture.token",
            origin: "https://atlas-review.vercel.app",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
      ),
      transport,
    );
  let response = await call(rpc("current_soccer_lay_quotes"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ quote_id: quoteA }]);
  response = await call(save(goodLegs));
  assert.equal(response.status, 200);
  assert.equal(await response.json(), layId);
  response = await call(savedRead);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ id: layId }]);
  response = await call(savedDelete);
  assert.equal(response.status, 204);
  assert.deepEqual(
    upstream.map((u) => u.method),
    ["POST", "POST", "GET", "DELETE"],
  );
  assert.equal(
    upstream[2].path,
    "/rest/v1/member_prop_lays?select=id%2Ctitle%2Clegs%2Cfirst_tipoff%2Ccreated_at&order=created_at.desc&limit=200",
  );
  assert.equal(upstream[3].path, `/rest/v1/member_prop_lays?id=eq.${layId}`);
  assert.equal(upstream[3].prefer, "return=minimal");

  const before = upstream.length;
  gate = false;
  assert.equal((await call(save(goodLegs))).status, 403);
  gate = true;
  member = false;
  assert.equal((await call(savedRead)).status, 403);
  member = true;
  assert.equal((await call(save([goodLegs[0]]))).status, 503);
  assert.equal(
    upstream.length,
    before,
    "denied requests never reach the data call",
  );
});
