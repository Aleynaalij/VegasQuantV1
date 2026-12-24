import { redirect } from "next/navigation";
import { researchOnDesk } from "@/lib/desk-research-route";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import NbaDesk from "@/components/nba-desk";
export const metadata = {
  title: "NBA | Vegas Quant",
  description: "NBA games, observed FanDuel lines and Vegas Quant selections.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The Research tab moved into the desk: forward old links there.
  const query = await searchParams;
  if (query.tab === "research") redirect(researchOnDesk("nba", query));
  return (
    <NbaDesk view="home" burgundyPreview={burgundyPresentationEnabled()} />
  );
}
