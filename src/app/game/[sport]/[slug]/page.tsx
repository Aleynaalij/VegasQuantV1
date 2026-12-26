import { notFound, redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameHubPath } from "@/lib/game-hub-path";
import { isLiveSport } from "@/lib/live-scores";
import { publishableKey, supabaseUrl } from "@/lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One address for every game, every sport: /game/<sport>/<slug> opens that game's hub. A game can
 * also be addressed by its id (the Prop Finder and old Research lounge links know ids, not slugs):
 * its slug is looked up in that sport's own table. An unknown id is a 404, never another game.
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
  if (UUID.test(slug)) {
    const db = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false } });
    const id = slug.toLowerCase();
    // Each sport's games live in their own table; a game id is never guessed across sports.
    const q =
      sport === "nba"
        ? db.from("nba_games").select("slug").eq("id", id)
        : sport === "nfl"
          ? db.from("games").select("slug").eq("id", id)
          : db.from("sports_games").select("slug").eq("id", id).eq("sport", sport);
    const { data, error } = await q.maybeSingle();
    // A lookup that could not run is not "no such game": say so and offer a retry.
    if (error)
      return (
        <main className="vq-page" role="alert">
          <h1>This game couldn’t be opened right now</h1>
          <p>The game list didn’t answer. This is temporary; the link itself is fine.</p>
          <p>
            <a href={`/game/${sport}/${id}`}>Try again</a> · <a href={`/${sport}`}>Open the {sport.toUpperCase()} desk</a>
          </p>
        </main>
      );
    if (!data?.slug || UUID.test(data.slug)) notFound();
    redirect(gameHubPath(sport, data.slug, tab));
  }
  redirect(gameHubPath(sport, slug, tab));
}
