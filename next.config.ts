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
  // The cheat sheet PNG export rasterizes text with these TTFs; Vercel has no system fonts.
  outputFileTracingIncludes: {
    "/api/nba/cheat-sheet": ["./src/assets/fonts/*.ttf"],
    "/api/nhl/cheat-sheet": ["./src/assets/fonts/*.ttf"],
    "/api/zone/card-pdf/threes/[day]": ["./src/assets/fonts/*.ttf"],
    "/api/zone/card-pdf/nhl/[id]": ["./src/assets/fonts/*.ttf"],
    "/api/zone/card-pdf/sheet/[id]": ["./src/assets/fonts/*.ttf"],
  },
  async redirects() {
    return [
      { source: "/slots", destination: "/", permanent: false },
      { source: "/account", destination: "/membership", permanent: false },
      // One page per sport (Mike, Dec 25): pages that repeated a desk now open that desk's tab.
      // Old links, bookmarks and shared URLs keep working; their query strings ride along.
      {
        source: "/nba/analysis",
        destination: "/nba?tab=trends",
        permanent: false,
      },
      {
        source: "/nba/rules",
        destination: "/nba?tab=trends#nba-rulebook",
        permanent: false,
      },
      {
        source: "/nba/cheat-sheet",
        destination: "/nba?tab=cheat-sheet",
        permanent: false,
      },
      {
        source: "/nhl/cheat-sheet",
        destination: "/nhl?tab=cheat-sheet",
        permanent: false,
      },
      { source: "/nba/props", destination: "/nba?tab=props", permanent: false },
      { source: "/matchups", destination: "/nfl", permanent: false },
      { source: "/games", destination: "/nfl", permanent: false },
      // The research lounge repeated every desk's research; it now lives on each desk.
      // An exact-game lounge link (?event=<sport>:<game id>) opens that game, not the desk's default
      // slate: /game/<sport>/<id> looks the game up by id. The lounge's topic/date/q filters are not
      // restored: the game page opens at its top, and carries its own date.
      {
        source: "/research",
        has: [
          {
            type: "query" as const,
            key: "event",
            value:
              "(?<eventSport>nfl|nba|nhl|ncaab):(?<eventId>[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
          },
        ],
        destination: "/game/:eventSport/:eventId",
        permanent: false,
      },
      ...(["nba", "nhl", "soccer", "nfl", "ncaab"] as const).map((sport) => ({
        source: "/research",
        has: [{ type: "query" as const, key: "sport", value: sport }],
        // The desk itself, at its top: section fragments differ by desk layout (classic vs framed)
        // and by access (player research is members-only), so a fragment could point at nothing.
        // NBA's Prop Finder research renders in both layouts for every visitor.
        destination: sport === "nba" ? "/nba?tab=props#nba-research" : `/${sport}`,
        permanent: false,
      })),
      {
        source: "/research",
        destination: "/nfl",
        permanent: false,
      },
      // The replay simulator was retired (Mike, Dec 25).
      { source: "/simulator", destination: "/", permanent: false },
      { source: "/simulator/:path*", destination: "/", permanent: false },
      { source: "/replays", destination: "/", permanent: false },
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
