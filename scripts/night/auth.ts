// Disposable, loopback-only Supabase Auth protocol subset. No persistent keys,
// network clients, signup, refresh, or caller-supplied role/session claims.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";

const app = "http://127.0.0.1:3129";
const secret = () => randomBytes(32).toString("base64url");

function principal(role: "owner" | "member", domain: string) {
  const key = randomBytes(20);
  const email = role + "@" + domain;
  const factor = randomUUID();
  const user = {
    id: randomUUID(),
    email,
    email_confirmed_at: new Date().toISOString(),
    is_anonymous: false,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider: "email" },
    user_metadata: { vq_welcome_version: 1 },
    factors: [{ id: factor, status: "verified", factor_type: "totp" }],
  };
  function code(time = Date.now()) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(time / 30000)));
    const digest = createHmac("sha1", key).update(counter).digest();
    const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
    return String(value % 1000000).padStart(6, "0");
  }
  return { role, factor, user, login: { email, password: secret(), code } };
}

type Principal = ReturnType<typeof principal>;
type Session = {
  account: Principal;
  expires: number;
  verified: boolean;
  challenge?: { id: string; until: number };
};

export async function startAuth(
  handle?: (body: unknown, token: string, origin: string) => Promise<unknown>,
  domain: "night.invalid" | "nba-guard.invalid" = "night.invalid",
) {
  const owner = principal("owner", domain);
  const member = principal("member", domain);
  const sessions = new Map<string, Session>();
  function current(token: string) {
    const session = sessions.get(token);
    if (session && session.expires > Date.now()) return session;
    sessions.delete(token);
    return null;
  }
  function authorize(token: string) {
    const session = current(token);
    return session?.verified ? session.account.role : null;
  }
  function issue(account: Principal, verified: boolean) {
    const token = secret();
    const expires_in = 900;
    sessions.set(token, {
      account,
      verified,
      expires: Date.now() + expires_in * 1000,
    });
    return {
      access_token: token,
      refresh_token: secret(),
      expires_in,
      token_type: "bearer",
      user: account.user,
    };
  }
  const server = createServer(async (req, res) => {
    function reply(value: unknown, status = 200) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    }
    const deny = () => reply({ message: "Access denied" }, 403);
    if (
      req.headers.host !== "127.0.0.1:54329" ||
      (req.headers.origin && req.headers.origin !== app)
    )
      return deny();
    res.setHeader("Access-Control-Allow-Origin", app);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "authorization,apikey,content-type,x-client-info,x-supabase-api-version,accept-profile,content-profile,prefer,range",
    );
    if (req.method === "OPTIONS") return reply(null, 204);
    try {
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8192) return deny();
      }
      const body = JSON.parse(raw || "{}");
      const token =
        req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? "";
      const session = current(token);
      const account = session?.account;
      const path = req.url?.split("?")[0];
      if (req.method === "GET") {
        if (
          domain === "nba-guard.invalid" &&
          req.url === "/rest/v1/rpc/nba_guard_access"
        )
          return reply(authorize(token) === "owner");
        if (path === "/rest/v1/community_profiles" && account)
          return reply([
            {
              username: account === owner ? "NightOwner" : "NightMember",
              avatar: "star",
            },
          ]);
        if (path === "/auth/v1/user" && account) return reply(account.user);
        if (path === "/rest/v1/feed_runs" && authorize(token) === "owner")
          return reply([]);
        return deny();
      }
      if (req.method !== "POST") return deny();
      if (req.url === "/auth/v1/token?grant_type=password") {
        const match = [owner, member].find(
          ({ login }) =>
            login.email === body.email && login.password === body.password,
        );
        return match ? reply(issue(match, false)) : deny();
      }
      if (path === "/rest/v1/rpc/membership_status") {
        const admin_account = account === owner;
        const admin = authorize(token) === "owner";
        return reply({
          allowed: admin || account === member,
          admin_account,
          admin,
          member_code: null,
          expires_at: null,
        });
      }
      if (!session || !account) return deny();
      if (path === "/auth/v1/logout") {
        sessions.delete(token);
        return reply(null, 204);
      }
      if (path === "/rest/v1/rpc/age_verification_status")
        return reply({
          required: true,
          verified: true,
          state: "verified",
          version: 1,
        });
      if (path === "/rest/v1/rpc/operations_support")
        return reply(
          body.p_action === "list" && authorize(token) === "owner"
            ? { state: "ready", tickets: [], next: null }
            : { state: "forbidden" },
        );
      if (
        path === "/rest/v1/rpc/night_shift" &&
        handle &&
        req.headers.origin === app &&
        authorize(token) === "owner"
      ) {
        const data = await handle(body, token, req.headers.origin);
        return reply(data);
      }
      if (session.verified) return deny();
      const base = "/auth/v1/factors/" + account.factor;
      if (path === base + "/challenge") {
        session.challenge = { id: randomUUID(), until: Date.now() + 60000 };
        return reply({
          id: session.challenge.id,
          type: "totp",
          expires_at: Math.floor(session.challenge.until / 1000),
        });
      }
      if (path === base + "/verify") {
        const challenge = session.challenge;
        delete session.challenge;
        const now = Date.now();
        if (
          !challenge ||
          challenge.id !== body.challenge_id ||
          now >= challenge.until ||
          (body.code !== account.login.code(now) &&
            body.code !== account.login.code(now - 5000))
        ) {
          sessions.delete(token);
          return deny();
        }
        sessions.delete(token);
        return reply(issue(account, true));
      }
      return deny();
    } catch {
      deny();
    }
  });
  server.listen(54329, "127.0.0.1");
  await once(server, "listening");
  return {
    owner: owner.login,
    member: member.login,
    authorize,
    revoke(token: string) {
      sessions.delete(token);
    },
    close() {
      sessions.clear();
      server.close();
      server.closeAllConnections();
    },
  };
}
