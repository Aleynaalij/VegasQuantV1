// The entire runtime. No application router, browser SDK, provider or general RPC client.
import type { IncomingMessage, ServerResponse } from "node:http";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
const fixtures: Record<string, string>[] = require("./fixtures.json");
const host = "vq-nba-guard-lab.vercel.app";
const origin = "https://" + host;
const ref = "kzmbmrcgibbjttvdlrjb";
const project = "https://" + ref + ".supabase.co";
const cookie = "__Host-nba-check";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const ttl = 300;

function configuration() {
  const e = process.env;
  const key = e.NIGHT_PUBLISHABLE_KEY,
    secret = e.NIGHT_COOKIE_KEY,
    owner = e.NIGHT_OWNER_ID;
  if (
    e.VERCEL_ENV !== "preview" ||
    e.VERCEL_PROJECT_ID !== "prj_BkGc3L0vsqRlbwupPEdqwIyS7LCf" ||
    e.NIGHT_ORIGIN !== origin ||
    e.NIGHT_SUPABASE_URL !== project ||
    e.NIGHT_MODE !== "nba-fixtures" ||
    !key ||
    !/^sb_publishable_[A-Za-z0-9_-]{20,128}$/.test(key) ||
    !owner ||
    !uuid.test(owner) ||
    !secret ||
    !/^[0-9a-f]{64}$/.test(secret) ||
    Object.keys(e).some(
      (k) =>
        e[k] &&
        /^(NEXT_PUBLIC_|SUPABASE_|DATABASE_URL|POSTGRES_|VQ_|STRIPE_|BILLING_|RESEND_|VAPID_|ODDS_|SPORTRADAR_|CRON_SECRET|LIVE_SCORES_)/.test(
          k,
        ),
    )
  )
    return null;
  return { key, owner, secret: Buffer.from(secret, "hex") };
}
type Config = NonNullable<ReturnType<typeof configuration>>;
function seal(c: Config, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", c.secret, iv);
  cipher.setAAD(Buffer.from(origin + c.owner));
  const body = cipher.update(
    JSON.stringify({ token, expires: Date.now() + ttl * 1000 }),
  );
  const value = Buffer.concat([
    iv,
    body,
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
  if (value.length > 3800) throw Error();
  return value;
}
function open(c: Config, value: string) {
  if (!/^[A-Za-z0-9_-]{40,3800}$/.test(value)) throw Error();
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) throw Error();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    c.secret,
    bytes.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(origin + c.owner));
  decipher.setAuthTag(bytes.subarray(-16));
  const { token, expires } = JSON.parse(
    Buffer.concat([
      decipher.update(bytes.subarray(12, -16)),
      decipher.final(),
    ]).toString(),
  );
  if (!Number.isSafeInteger(expires) || expires <= Date.now()) throw Error();
  return token as string;
}

function client(c: Config) {
  async function call(path: string, token?: string, body?: object) {
    const response = await fetch(project + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
      headers: {
        apikey: c.key,
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw Error();
    return response.status === 204 ? null : response.json();
  }
  async function login(email: string, password: string, code: string) {
    if (!/^(owner|member|reviewer)@nba-guard\.invalid$/.test(email))
      throw Error();
    const first = await call("/auth/v1/token?grant_type=password", undefined, {
      email,
      password,
    });
    if (!first.access_token) throw Error();
    let current = first.access_token;
    try {
      const factor = first.user?.factors?.find(
        (f: Record<string, string>) =>
          f.factor_type === "totp" && f.status === "verified",
      );
      if (!factor || !uuid.test(factor.id)) throw Error();
      const base = "/auth/v1/factors/" + factor.id;
      const challenge = await call(base + "/challenge", first.access_token, {});
      if (!uuid.test(challenge.id)) throw Error();
      const verified = await call(base + "/verify", first.access_token, {
        challenge_id: challenge.id,
        code,
      });
      if (!verified.access_token) throw Error();
      current = verified.access_token;
      await authorize(current);
      return seal(c, current);
    } catch {
      // Never leave a denied login with a usable browser session.
      await call("/auth/v1/logout?scope=local", current, {}).catch(
        () => undefined,
      );
      throw Error();
    }
  }
  async function authorize(token: string) {
    const user = await call("/auth/v1/user", token);
    if (
      user?.id !== c.owner ||
      user.email !== "owner@nba-guard.invalid" ||
      user.is_anonymous !== false ||
      !user.email_confirmed_at
    )
      throw Error();
    // The lab exposes a single Boolean check. No ticket data or action parameters.
    if ((await call("/rest/v1/rpc/nba_guard_access", token)) !== true)
      throw Error();
  }
  return {
    login,
    authorize,
    logout: (token: string) => call("/auth/v1/logout?scope=local", token, {}),
  };
}

const page = (
  body: string,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blackbox · Access check</title>
<style>body{font:17px/1.55 system-ui;color:#edf5fb;background:#101623;max-width:43rem;margin:7vh auto;padding:1rem}b{color:#79ebcc}article,form{padding:1.2rem;margin:1rem 0;background:#1c2739;border-radius:14px}input,button{box-sizing:border-box;display:block;font:inherit;width:100%;padding:.65rem;margin:.3rem 0 1rem;border:0;border-radius:6px}button{background:#79ebcc;font-weight:bold}h1{line-height:1.15}small{color:#bbc8d9}</style>
<main><b>BLACKBOX &nbsp; / &nbsp; TEST DATA ONLY</b><h1>NBA three-point Dealer</h1><p>Access check only. Live coverage remains unknown.</p>${body}</main></html>`;
const form = page(
  `<form method="post"><label>Validation email<input type="email" name="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><label>Authenticator code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></label><button name="action" value="login">Verify and view fixtures</button></form>`,
);
const escapeHtml = (v: string) =>
  v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const report = page(
  fixtures
    .map(
      (x) =>
        `<article><small>${escapeHtml(x.slate)} ET · Checked ${escapeHtml(x.checkedAt)}</small><h2>${escapeHtml(x.status.replaceAll("_", " "))}</h2>${escapeHtml(x.reason)}</article>`,
    )
    .join("") +
    `<form method="post"><button name="action" value="logout">Sign out</button></form>`,
);
async function parse(req: IncomingMessage) {
  if (
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/x-www-form-urlencoded"
  )
    throw Error();
  let raw = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    raw += part;
    if (raw.length > 4096) throw Error();
  }
  return new URLSearchParams(raw);
}
async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  function end(status: number, html = "Access unavailable") {
    res.statusCode = status;
    res.end(html);
  }
  function set(value = "") {
    res.setHeader(
      "Set-Cookie",
      cookie +
        "=" +
        value +
        "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
        (value ? ttl : 0),
    );
  }
  const c = configuration();
  if (!c) return end(503);
  if (
    req.headers.host !== host ||
    req.url !== "/admin/operations" ||
    req.headers.authorization ||
    (req.headers.origin && req.headers.origin !== origin)
  )
    return end(403);
  const api = client(c);
  const values =
    req.headers.cookie
      ?.split(/;\s*/)
      .filter((x) => x.startsWith(cookie + "=")) ?? [];
  if (values.length > 1) return end(403);
  const value = values[0]?.slice(cookie.length + 1);
  try {
    if (req.method === "GET") {
      if (!value) return end(200, form);
      await api.authorize(open(c, value));
      return end(200, report);
    }
    if (req.method !== "POST") return end(405);
    const fields = await parse(req);
    const keys = [...fields.keys()].sort().join(",");
    if (keys === "action" && fields.get("action") === "logout" && value) {
      set();
      await api.logout(open(c, value));
    } else if (
      keys === "action,code,email,password" &&
      fields.get("action") === "login" &&
      !value
    ) {
      const code = fields.get("code")!,
        email = fields.get("email")!,
        password = fields.get("password")!;
      if (!/^\d{6}$/.test(code) || !email || !password) return end(403);
      const sealed = await api.login(email, password, code);
      set(sealed);
    } else return end(403);
    res.setHeader("Location", "/admin/operations");
    return end(303, "");
  } catch {
    set();
    return end(403, "Access denied. Return to the access check to sign in.");
  }
}
module.exports = handler;
