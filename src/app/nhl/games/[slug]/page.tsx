import { matchupSlug } from "@/lib/matchup-slug";
import SportGame from "@/components/sport/sport-game";
export const metadata = {
  title: "NHL matchup | Vegas Quant",
  description: "NHL matchup, FanDuel markets and reported injuries.",
};
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const slug = await matchupSlug("nhl", (await params).slug);
  return <SportGame key={slug} sport="nhl" slug={slug} />;
}
