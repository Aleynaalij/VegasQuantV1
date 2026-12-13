import type { NextConfig } from "next";
import { localBurgundyPreviewEnabled } from "./src/lib/burgundy-preview-policy";
import { stageBuildProfile } from "./src/lib/private-access-stage-config";

const profile = stageBuildProfile(process.env);
const stagingExtensions = ["stage.ts", "stage.tsx"];

const config: NextConfig = {
  // The local design browser reaches this dev server through the loopback preview proxy.
  ...(localBurgundyPreviewEnabled() && { allowedDevOrigins: ["127.0.0.1"] }),
  env: { VQ_COMBINED_STAGE_BUILD: profile === "combined" ? "1" : "0" },
  // VQ Slots was retired (Mike, Dec 8): old links get a real HTTP redirect Home.
  // The NHL scorers list lives in the desk's Goal scorers tab; the older standalone page errored
  // intermittently in the Dec 12 audit, so its URL now lands on the tab.
  async redirects() {
    return [
      { source: "/slots", destination: "/", permanent: false },
      {
        source: "/nhl/scorers",
        destination: "/nhl?tab=scorers",
        permanent: false,
      },
    ];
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
