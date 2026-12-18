import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { startAuth } from "../scripts/night/auth";

const host = "vq-nba-guard-lab.vercel.app";
const url = "https://kzmbmrcgibbjttvdlrjb.supabase.co";
const path = "/admin/operations";
const local = "http://127.0.0.1:54329";

test("NBA isolated artifact • no application fallback, live evidence or business actions", async (t) => {
  const dir = execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/night/guard/build.ts"],
    { encoding: "utf8" },
  ).trim();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = dir + "/.vercel/output";
  const fn = output + "/functions/admin/operations.func";
  assert.deepEqual(
    readdirSync(output, { recursive: true, encoding: "utf8" }).sort(),
    [
      "config.json",
      "functions",
      "functions/admin",
      "functions/admin/operations.func",
      ...[".vc-config.json", "fixtures.json", "index.js"].map(
        (f) => "functions/admin/operations.func/" + f,
      ),
    ],
  );
  assert.doesNotMatch(
    readFileSync(fn + "/index.js", "utf8"),
    /apwndmcsjxzjxnpxfywo|operations_support|uowearboulykfcwnuirn|vegasquant\.app|nba_publication_evidence|service_role|NEXT_PUBLIC_SUPABASE_URL/,
  );
  const auth = await startAuth(undefined, "nba-guard.invalid");
  t.after(() => auth.close());
  const native = global.fetch;
  const user = await native(local + "/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify(auth.owner),
  }).then((r) => r.json());
  const config: Record<string, string> = {
    VERCEL_ENV: "preview",
    VERCEL_PROJECT_ID: "prj_BkGc3L0vsqRlbwupPEdqwIyS7LCf",
    NIGHT_ORIGIN: "https://" + host,
    NIGHT_MODE: "nba-fixtures",
    NIGHT_SUPABASE_URL: url,
    NIGHT_PUBLISHABLE_KEY:
      "sb_publishable_" + randomBytes(30).toString("base64url"),
    NIGHT_OWNER_ID: user.user.id,
    NIGHT_COOKIE_KEY: randomBytes(32).toString("hex"),
  };
  const env = process.env;
  process.env = {
    NODE_ENV: "test",
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
    ...config,
  };
  t.after(() => {
    process.env = env;
    global.fetch = native;
  });
  let calls = 0,
    gate = 0,
    denied = false,
    preMfa = false,
    first = "",
    verified = "";
  const invalid: string[] = [];
  global.fetch = async (input, init) => {
    calls++;
    const suffix = String(input).slice(url.length);
    if (
      !String(input).startsWith(url + "/") ||
      init?.redirect !== "error" ||
      init.cache !== "no-store" ||
      !(
        (init.method === "GET" &&
          (suffix === "/auth/v1/user" ||
            (suffix === "/rest/v1/rpc/nba_guard_access" && !init.body))) ||
        (init.method === "POST" &&
          /^\/auth\/v1\/(token\?grant_type=password|factors\/[a-f0-9-]+\/(challenge|verify)|logout\?scope=local)$/.test(
            suffix,
          ))
      )
    ) {
      invalid.push(suffix);
      throw Error();
    }
    if (suffix.includes("nba_guard_access")) {
      gate++;
      if (denied) return Response.json({ state: "forbidden" });
    }

    const response = await native(local + suffix, init);
    if (suffix.includes("token?") && response.ok)
      first = (await response.clone().json()).access_token;
    if (suffix.endsWith("/verify") && response.ok) {
      verified = (await response.clone().json()).access_token;
      if (preMfa) return Response.json({ access_token: first });
    }
    return response;
  };
  const server = createServer(require(fn + "/index.js"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  function send(
    body = "",
    cookie = "",
    route = path,
    headers: Record<string, string> = {},
    method = body ? "POST" : "GET",
  ) {
    return new Promise<{ status: number; body: string; cookie: string }>(
      (resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path: route,
            method,
            headers: {
              host,
              origin: "https://" + host,
              "content-type": "application/x-www-form-urlencoded",
              cookie,
              ...headers,
            },
          },
          (res) => {
            let html = "";
            res.on("data", (c) => (html += c));
            res.on("end", () => {
              assert.equal(res.headers["cache-control"], "private, no-store");
              resolve({
                status: res.statusCode!,
                body: html,
                cookie: res.headers["set-cookie"]?.[0] ?? "",
              });
            });
          },
        );
        req.on("error", reject);
        req.end(body);
      },
    );
  }
  function login(account = auth.owner, code = account.code()) {
    return new URLSearchParams({
      action: "login",
      email: account.email,
      password: account.password,
      code,
    }).toString();
  }
  await t.test(
    "missing settings, production, wrong project, mixed credentials and alternate hosts fail before egress",
    async () => {
      for (const key of Object.keys(config)) {
        delete process.env[key];
        assert.equal((await send(login())).status, 503);
        process.env[key] = config[key];
      }
      for (const [key, value] of Object.entries({
        VERCEL_ENV: "production",
        VERCEL_PROJECT_ID: "prj_nOLCSmAPzjc5jayXwJ2gJNYXIT9P",
        NIGHT_SUPABASE_URL: "https://uowearboulykfcwnuirn.supabase.co",
        NIGHT_ORIGIN: "https://vegasquant.app",
        NIGHT_PUBLISHABLE_KEY: "sb_secret_test",
        SUPABASE_SERVICE_ROLE_KEY: "blocked",
        VQ_PUBLICATION_PREVIEW_LIVE_ENABLED: "true",
        NEXT_PUBLIC_SUPABASE_URL: url,
        STRIPE_SECRET_KEY: "blocked",
      })) {
        process.env[key] = value;
        assert.equal((await send(login())).status, 503);
        process.env = {
          NODE_ENV: "test",
          NO_PROXY: "127.0.0.1,localhost",
          no_proxy: "127.0.0.1,localhost",
          ...config,
        };
      }
      assert.equal(
        (await send(login(), "", path, { host: "other.invalid" })).status,
        403,
      );
      assert.equal(
        (await send(login(), "", path, { origin: "https://other.invalid" }))
          .status,
        403,
      );
      assert.equal(
        (await send(login().replace("nba-guard.invalid", "example.com")))
          .status,
        403,
      );
      assert.equal(calls, 0);
    },
  );
  await t.test(
    "anonymous, wrong MFA, pre-MFA, member and wrong owner cannot read fixtures",
    async () => {
      const anonymous = await send();
      assert.match(anonymous.body, /Authenticator code/);
      assert.doesNotMatch(anonymous.body, /PUBLISHED/);
      assert.equal((await send(login(auth.owner, "invalid"))).status, 403);
      const now = Date.now();
      const valid = [now - 5000, now, now + 30000].map((x) =>
        auth.owner.code(x),
      );
      const bad = ["000000", "111111", "222222", "333333"].find(
        (x) => !valid.includes(x),
      )!;
      assert.equal((await send(login(auth.owner, bad))).status, 403);
      preMfa = true;
      assert.equal((await send(login())).status, 403);
      preMfa = false;
      assert.equal((await send(login(auth.member))).status, 403);
      process.env.NIGHT_OWNER_ID = randomUUID();
      assert.equal((await send(login())).status, 403);
      process.env.NIGHT_OWNER_ID = config.NIGHT_OWNER_ID;
    },
  );
  const signIn = await send(login());
  assert.equal(signIn.status, 303);
  assert.match(
    signIn.cookie,
    /Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=300/,
  );
  const cookie = signIn.cookie.split(";")[0];
  assert.ok(!cookie.includes(verified));
  await t.test(
    "only the test report is rendered after fresh session and admin checks",
    async () => {
      const before = gate;
      const report = await send("", cookie);
      assert.equal(report.status, 200);
      assert.match(report.body, /TEST DATA ONLY/);
      assert.match(report.body, /PUBLISHED/);
      assert.match(report.body, /EVIDENCE UNAVAILABLE/);
      assert.doesNotMatch(
        report.body,
        /ticket|access_token|<script|@night.invalid/i,
      );
      assert.equal(gate, before + 1);
      denied = true;
      assert.equal((await send("", cookie)).status, 403);
      denied = false;
    },
  );
  await t.test(
    "owner cannot mutate, inject actions, access other routes or supply a bearer",
    async () => {
      const before = calls;
      for (const action of [
        "list",
        "submit",
        "triage",
        "publish",
        "retry",
        "notify",
        "apply",
        "rollback",
        "grant",
        "login&action=logout",
      ]) {
        assert.equal((await send("action=" + action, cookie)).status, 403);
      }
      for (const route of [
        "/api/operations",
        "/api/night",
        "/admin/operations?live=true",
        "/rest/v1/rpc/operations_support",
        "/",
      ]) {
        assert.equal((await send("", cookie, route)).status, 403);
      }
      assert.equal(
        (await send("", cookie, path, { authorization: "Bearer " + verified }))
          .status,
        403,
      );
      assert.equal((await send("", cookie, path, {}, "DELETE")).status, 405);
      assert.equal(calls, before);
    },
  );
  await t.test(
    "tampering, expiry, revocation and logout invalidate replay",
    async () => {
      assert.equal((await send("", cookie + "x")).status, 403);
      assert.equal((await send("", cookie + "; " + cookie)).status, 403);
      const now = Date.now;
      try {
        Date.now = () => now() + 301000;
        assert.equal((await send("", cookie)).status, 403);
      } finally {
        Date.now = now;
      }
      auth.revoke(verified);
      assert.equal((await send("", cookie)).status, 403);
      const second = (await send(login())).cookie.split(";")[0];
      assert.equal((await send("action=logout", second)).status, 303);
      assert.equal((await send("", second)).status, 403);
    },
  );
  assert.deepEqual(invalid, []);
});

test("NBA branch cannot select the full application build", () => {
  assert.throws(
    () =>
      execFileSync(process.execPath, ["--import", "tsx", "next.config.ts"], {
        env: { ...process.env, VERCEL_GIT_COMMIT_REF: "codex/night-lab" },
        stdio: "pipe",
      }),
    /Use the isolated NBA preview artifact/,
  );
  assert.equal(
    JSON.parse(readFileSync("vercel.json", "utf8")).git.deploymentEnabled[
      "codex/night-lab"
    ],
    false,
  );
});
