import { randomBytes, createHmac } from "node:crypto";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { networkInterfaces } from "node:os";
assert.deepEqual(Object.keys(networkInterfaces()), ["lo"]);
// Ephemeral local API keys only. The browser signs in through the real password form.
const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
function key(role) {
  const data =
    encode({ alg: "HS256", typ: "JWT" }) +
    "." +
    encode({
      role,
      iss: "supabase",
      exp: Math.floor(Date.now() / 1000) + 1800,
    });
  return (
    data +
    "." +
    createHmac("sha256", process.env.GOTRUE_JWT_SECRET)
      .update(data)
      .digest("base64url")
  );
}
const fixtures = { anon: key("anon") };
for (const name of ["member", "free"]) {
  const email = name + "@fixture.invalid",
    password = randomBytes(24).toString("hex") + "Ab3!";
  const r = await fetch("http://127.0.0.1:9999/admin/users", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + key("service_role"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { vq_welcome_version: 1 },
    }),
  });
  assert.ok(r.ok, "fixture create status " + r.status);
  const u = await r.json();
  assert.ok(u.id && u.email_confirmed_at && u.role === "authenticated");
  fixtures[name] = { email, password, id: u.id };
}
writeFileSync("harness/local.json", JSON.stringify(fixtures), {
  mode: 0o600,
  flag: "wx",
});
