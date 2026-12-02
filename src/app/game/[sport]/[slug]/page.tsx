import { notFound, redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameHubPath } from "@/lib/game-hub-path";
import { isLiveSport } from "@/lib/live-scores";
import { publishableKey, supabaseUrl } from "@/lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One address for every game, every sport: /game/<sport>/<slug> opens that game's hub. An NBA game
 * can also be addressed by its id (the Prop Finder knows ids, not slugs): its slug is looked up.
 */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ sport: string; slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ sport, slug }, { tab }] = await Promise.all([params, searchParams]);
  if (!isLiveSport(sport)) notFound();
  if (sport === "nba" && UUID.test(slug)) {
    const db = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false } });
    const { data } = await db.from("nba_games").select("slug").eq("id", slug).maybeSingle();
    if (!data?.slug) notFound();
    redirect(gameHubPath("nba", data.slug, tab));
  }
  redirect(gameHubPath(sport, slug, tab));
}
