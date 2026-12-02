import { redirect } from "next/navigation";
import { gamePicksPath } from "@/lib/game-picks";

/** Game picks moved into the game hub's Picks tab (one place per game); old links still land there. */
export default async function GamePicksPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  redirect(gamePicksPath(slug));
}
