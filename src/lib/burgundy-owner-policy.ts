import {
  productionOwnerConfig,
  verifyProductionOwner,
} from "./production-owner-preview";

type Env = Record<string, string | undefined>;
type SessionLive = (user: string, session: string) => Promise<boolean>;
const ownerOrigins = new Set([
  "https://vegasquant.app",
  "https://www.vegasquant.app",
  "https://vegas-quant-v1.vercel.app",
]);

function ownerEnvironment(env: Env): Env | null {
  // Separate from the Home 2.0 member settings. Do not touch their audience.
  const owner = env.VQ_BURGUNDY_OWNER_ID?.trim();
  if (
    env.VQ_BURGUNDY_OWNER_PREVIEW !== "1" ||
    env.VQ_DESIGN_FIXTURES === "1" ||
    !owner ||
    owner.includes(",")
  )
    return null;
  const checked = {
    ...env,
    HOME2_PRODUCTION: "owners",
    HOME2_OWNER_IDS: owner,
  };
  return productionOwnerConfig(checked) ? checked : null;
}

export function burgundyOwnerConfigured(env: Env) {
  return ownerEnvironment(env) !== null;
}

export async function burgundyOwnerResponse(
  req: Request,
  env: Env,
  live: SessionLive,
  request: typeof fetch = fetch,
) {
  const reply = (enabled: boolean, status: number) =>
    Response.json(
      { enabled },
      {
        status,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Authorization, Origin",
          "X-Robots-Tag": "noindex",
        },
      },
    );
  const config = ownerEnvironment(env);
  if (!config) return reply(false, 404);
  const origin = new URL(req.url).origin;
  if (
    req.method !== "POST" ||
    !ownerOrigins.has(origin) ||
    req.headers.get("origin") !== origin
  )
    return reply(false, 403);
  const token =
    req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;
  if (!(await verifyProductionOwner(config, token, request)) || !token)
    return reply(false, 403);
  try {
    // Only use the claims after the pinned Auth server verifies this token.
    const claims = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    return (await live(claims.sub, claims.session_id)) === true &&
      claims.exp * 1000 > Date.now()
      ? reply(true, 200)
      : reply(false, 403);
  } catch {
    return reply(false, 403);
  }
}
