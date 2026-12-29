import { Suspense } from "react";
import { permanentRedirect } from "next/navigation";
import { getDeskOrEmpty } from "@/lib/data";
import HomeExperience from "@/components/consumer/home-experience";
import { consumerExperienceEnabled } from "@/lib/consumer-experience";
import VqLobby from "@/components/vq-lobby";
import { productionOwnerPreviewConfigured } from "@/lib/production-owner-server";
import Home3Experience from "@/components/consumer/home3-experience";
import { currentHomePodcastList } from "@/lib/home-podcast-release";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
export const dynamic = "force-dynamic";
/**
 * The neutral Vegas Quant lobby. Old NFL-desk links that carried a game (`/?game=<slug>`, shared and
 * bookmarked before the desk moved to /nfl) keep working: they land on the same game at /nfl with
 * every other query parameter kept. Hash-only links (`/#home-games`) never reach the server; the
 * lobby forwards those in the browser.
 */
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  if (Object.hasOwn(query, "game")) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      for (const v of Array.isArray(value)
        ? value
        : value === undefined
          ? []
          : [value])
        params.append(key, v);
    permanentRedirect(`/nfl?${params.toString()}#home-games`);
  }
  if (consumerExperienceEnabled(process.env)) {
    const desk = await getDeskOrEmpty();
    return (
      <Suspense fallback={<p role="status">Opening Home…</p>}>
        <HomeExperience
          nflGames={desk.games}
          nflUnavailable={Boolean(desk.unavailable)}
        />
      </Suspense>
    );
  }
  // Start one request per page. Stream only the schedule to modern Home so
  // the account check, headlines and other sports can start independently.
  const schedule = getDeskOrEmpty().then((desk) => ({
    games: desk.games,
    unavailable: Boolean(desk.unavailable),
  }));
  const clips = currentHomePodcastList(process.env);
  if (burgundyPresentationEnabled())
    return <Home3Experience burgundyPreview schedule={schedule} clips={clips} />;
  // Production: the new Home for everyone, rendered by the server, so the classic lobby never
  // flashes first (Mike, 2026-11-28: "remove the old one entirely"). Signed-out visitors get it too;
  // member-only sections lock themselves. Unsetting HOME2_PRODUCTION restores the classic lobby.
  if (productionOwnerPreviewConfigured())
    return <Home3Experience schedule={schedule} burgundyPreview clips={clips} />;
  // The glass redesign's own preview deployment (and VQ_GLASS_HOME=1 locally) shows the same Home as
  // production so it can be reviewed on a link. Staging, CI and every other preview keep the lobby.
  if (
    (process.env.VERCEL_ENV === "preview" &&
      process.env.VERCEL_GIT_COMMIT_REF === "claude/glass-redesign") ||
    process.env.VQ_GLASS_HOME === "1"
  )
    return <Home3Experience burgundyPreview schedule={schedule} clips={clips} />;
  const desk = await schedule;
  return (
    <VqLobby nflGames={desk.games} nflUnavailable={Boolean(desk.unavailable)} />
  );
}
