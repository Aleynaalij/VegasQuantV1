import type { NextConfig } from "next";
import { localBurgundyPreviewEnabled } from "./src/lib/burgundy-preview-policy";
import { stageBuildProfile } from "./src/lib/private-access-stage-config";

// This branch ships only the isolated prebuilt NBA function. Never build the full app for it on Vercel.
if (["codex/night-guard","codex/night-lab"].includes(process.env.VERCEL_GIT_COMMIT_REF ?? "") || process.env.NIGHT_MODE === "nba-fixtures") {
  throw new Error("Use the isolated NBA preview artifact.");
}

const profile = stageBuildProfile(process.env);
const stagingExtensions = ["stage.ts", "stage.tsx"];

const config: NextConfig = {
  // The local design browser reaches this dev server through the loopback preview proxy.
  ...(localBurgundyPreviewEnabled() && { allowedDevOrigins: ["127.0.0.1"] }),
  env: { VQ_COMBINED_STAGE_BUILD: profile === "combined" ? "1" : "0" },
  // VQ Slots was retired (Mike, Dec 8): old links get a real HTTP redirect Home.
  async redirects() {
    return [{ source: "/slots", destination: "/", permanent: false }];
  },
  // Next's custom route extensions trace a client manifest that route handlers
  // do not emit. Keep Vercel from packaging that nonexistent file. Page client
  // manifests and the standard build's tracing remain unchanged.
  ...(profile !== "standard" && {
    outputFileTracingExcludes: {
      "/api/staging/**": [
        ".next/server/app/**/route_client-reference-manifest.js",
      ],
      "/staging/**": [".next/server/app/**/route_client-reference-manifest.js"],
    },
  }),
  ...(profile === "gate" && { pageExtensions: stagingExtensions }),
  ...(profile === "combined" && {
    pageExtensions: [
      "combined.ts",
      ...stagingExtensions,
      "tsx",
      "ts",
      "jsx",
      "js",
    ],
  }),
};
export default config;
