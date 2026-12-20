import { createClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { publishableKey, supabaseUrl } from "@/lib/supabase";
import { normalizedSlug } from "@/lib/game-hub-path";
import { NBA_GAME_COLUMNS } from "@/lib/nba-board";
import NbaGameDetail from "@/components/nba-game-detail";
export const metadata = {
  title: "NBA matchup | Vegas Quant",
  description: "NBA matchup, sportsbook snapshots and recorded player form.",
};
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const slug = normalizedSlug((await params).slug);
  if (!slug) notFound();
  const db = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false },
  });
  const { data, error } = await db
    .from("nba_games")
    .select(NBA_GAME_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error("NBA matchup unavailable");
  if (!data) notFound();
  return <NbaGameDetail key={data.id} initial={data} />;
}
