import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const { startAuth } = require("./auth.ts");
const { historicalBrief } = require("./history.ts");
const { Ledger } = require("./ledger.ts");
const { shift, frame } = require("./cases.ts");
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
if (
  readdirSync(".").some(
    (p) => /^\.env($|\.)/.test(p) && p !== ".env.example",
  ) ||
  process.env.VERCEL
)
  throw Error("Use a clean disposable checkout without environment files");
const env = {
  APP_URL: "http://127.0.0.1:3129",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54329",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_localNightOnly",
  NEXT_TELEMETRY_DISABLED: "1",
  LIVE_SCORES_DISABLED: "1",
  PATH: process.env.PATH,
};
Object.assign(process.env, env);
const { requestUser, sameOrigin } = require("../../src/lib/billing-server.ts");
const dir = mkdtempSync(join(tmpdir(), "night-"));
const ledger = new Ledger(join(dir, "journal.db"));
const command = z.strictObject({
  action: z.enum([
    "view",
    "replay",
    "approve",
    "reject",
    "expire",
    "resubmit",
    "apply",
    "rollback",
  ]),
  hash: z.string().max(64),
});
function replay() {
  return ledger.run(() => [...shift(), frame("2026-12-07", "failed", 15)]);
}

const auth = await startAuth(async (body, token, origin) => {
  const req = new Request(env.NEXT_PUBLIC_SUPABASE_URL, {
    headers: { origin, authorization: "Bearer " + token },
  });
  const session = await requestUser(req);
  if (!session || !sameOrigin(req) || auth.authorize(token) !== "owner")
    throw Error();
  const { action, hash } = command.parse(body);
  // The sealed export has no decision channel and never enters the mutable ledger.
  const archive = historicalBrief();
  const state =
    action === "view"
      ? ledger.view()
      : action === "replay"
        ? replay()
        : ledger.decide(action, hash);
  return { ...state, archive };
});
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "-p",
    "3129",
  ],
  {
    env: {
      ...env,
      HOME: dir,
      NODE_OPTIONS:
        "--require=" + join(process.cwd(), "scripts/night/local.cjs"),
    },
    stdio: "inherit",
    detached: true,
  },
);
const schedule = setInterval(replay, 300000);
function stop() {
  clearInterval(schedule);
  try {
    process.kill(-app.pid, "SIGTERM");
  } catch {}
  auth.close();
  ledger.close();
  rmSync(dir, { recursive: true, force: true });
}
process.once("SIGINT", () => process.exit(130));
process.once("SIGTERM", () => process.exit(143));
process.once("exit", stop);
replay();
async function negative(login) {
  const c = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      global: { headers: { Origin: env.APP_URL } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const denied = async () =>
    assert.equal(
      (
        await c.rpc("night_shift", {
          action: "approve",
          hash: ledger.view().hash,
        })
      ).status,
      403,
    );
  await denied();
  const { data, error } = await c.auth.signInWithPassword({
    email: login.email,
    password: login.password,
  });
  assert.ifError(error);
  await denied();
  const result = await c.auth.mfa.challengeAndVerify({
    factorId: data.user.factors[0].id,
    code: login.code(),
  });
  assert.ifError(result.error);
  if (login === auth.member) await denied();
  else {
    assert.equal(
      (await c.rpc("night_shift", { action: "view", hash: "" })).status,
      200,
    );
    assert.equal(
      (await c.rpc("night_shift", { action: "publish", hash: "" })).status,
      403,
    );
    auth.revoke(result.data.access_token);
    await denied();
  }
}
process.on("unhandledRejection", (e) => {
  console.error(e);
  process.exit(1);
});
process.on("uncaughtException", (e) => {
  console.error(e);
  process.exit(1);
});
if (process.argv.includes("--accept")) {
  await negative(auth.member);
  await negative(auth.owner);
  console.log("Anonymous, member, AAL1, revoked and publish denied");
  for (let i = 0; i < 100; i++) {
    if (app.exitCode !== null) throw Error("Next exited");
    try {
      if ((await fetch(env.APP_URL + "/membership")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  await (await import("./browser.mjs")).exercise(auth.owner);
  console.log(historicalBrief().brief);
  const s = ledger.view();
  assert.equal(s.phase, "Rolled back");
  assert.equal(s.rule, "confirm");
  assert.ok(s.runs > 0);
  assert.equal(s.findings.at(-1).packet.status, "missing");
  assert.equal(replay().findings.at(-1).packet.status, "pending");
  console.log(
    JSON.stringify({
      hash: s.hash,
      brief: s.brief,
      phase: s.phase,
      events: s.history.map((e) => e.action),
    }),
  );
  process.exit(0);
} else {
  console.log(
    "Synthetic login only",
    env.APP_URL + "/membership",
    auth.owner.email,
    auth.owner.password,
  );
  const show = () => console.log("Local authenticator", auth.owner.code());
  show();
  setInterval(show, 10000).unref();
  await once(app, "exit");
  process.exit(0);
}
