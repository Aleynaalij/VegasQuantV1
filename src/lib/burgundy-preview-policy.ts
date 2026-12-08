import { discoveryStagingEnabled } from "./discovery/access";

/** Local-only visual review, never a hosted or production fixture switch. */
export function localBurgundyPreviewEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    env.NODE_ENV === "development" &&
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    env.VQ_BURGUNDY_PREVIEW === "1"
  );
}

/** Server-side presentation opt-in. Existing Atlas authorization applies independently. */
export function burgundyPreviewEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    localBurgundyPreviewEnabled(env) ||
    (env.NODE_ENV === "production" &&
      env.VERCEL === "1" &&
      env.VERCEL_ENV === "preview" &&
      env.VQ_STAGE_BUILD_PROFILE === "combined" &&
      env.VQ_BURGUNDY_STAGE === "1" &&
      env.VQ_DESIGN_FIXTURES !== "1" &&
      discoveryStagingEnabled(env))
  );
}
