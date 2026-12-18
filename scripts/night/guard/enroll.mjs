// Owner-operated on a private, non-recorded terminal only. Never packaged.
import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stdout } from "node:process";

async function enroll() {
  const role = process.argv[2];
  if (
    !stdin.isTTY ||
    !stdout.isTTY ||
    process.env.CI ||
    !["owner", "member", "reviewer"].includes(role)
  )
    throw Error();
  const email = role + "@nba-guard.invalid";
  const origin = "https://kzmbmrcgibbjttvdlrjb.supabase.co";
  const rl = createInterface({
    input: stdin,
    output: new Writable({
      write(_c, _e, cb) {
        cb();
      },
    }),
    terminal: true,
  });
  const ask = async (label) => {
    stdout.write(label);
    const value = await rl.question("");
    stdout.write("\n");
    return value;
  };
  let db;
  stdout.write("\x1b[?1049h");
  try {
    const key = await ask("Lab publishable key (hidden) ");
    if (!/^sb_publishable_[A-Za-z0-9_-]{20,128}$/.test(key)) throw Error();
    db = createClient(origin, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (input, init) => {
          const url = new URL(
            typeof input === "string"
              ? input
              : input instanceof URL
                ? input.href
                : input.url,
          );
          if (url.origin !== origin || !url.pathname.startsWith("/auth/v1/"))
            throw Error();
          return fetch(input, { ...init, redirect: "error" });
        },
      },
    });
    const login = await db.auth.signInWithPassword({
      email,
      password: await ask(email + " password (hidden) "),
    });
    if (
      login.error ||
      login.data.user?.email !== email ||
      login.data.user.factors?.length
    )
      throw Error();
    const result = await db.auth.mfa.enroll({
      factorType: "totp",
      issuer: "VQ NBA guard lab",
      friendlyName: role + " lab",
    });
    if (result.error) throw Error();
    stdout.write(
      "Add this private setup key in your authenticator for " +
        email +
        "\n" +
        result.data.totp.secret +
        "\n",
    );
    const code = await ask("Six-digit code (hidden) ");
    const verified = await db.auth.mfa.challengeAndVerify({
      factorId: result.data.id,
      code,
    });
    if (verified.error) throw Error();
  } finally {
    rl.close();
    stdout.write("\x1b[2J\x1b[?1049l");
    if (db && (await db.auth.signOut({ scope: "local" })).error) throw Error();
  }
}
enroll()
  .then(() => console.log("Lab enrollment verified."))
  .catch(() => {
    console.error(
      "Enrollment stopped. Check the selected lab account and factor status privately before retrying.",
    );
    process.exitCode = 1;
  });
