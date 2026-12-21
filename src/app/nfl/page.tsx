import { ResearchEntry } from "@/components/research/entry";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { getDeskOrEmpty } from "@/lib/data";
import DeskApp from "@/components/desk";
export const dynamic = "force-dynamic";
export const metadata = { title: "NFL desk | Vegas Quant" };
/** The NFL desk (formerly the root page). "/" is the neutral lobby. */
export default async function NflDesk({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; view?: string }>;
}) {
  const query = await searchParams;
  const framed = burgundyPresentationEnabled();
  if (query.tab === "research" && query.view !== "reports")
    return <ResearchEntry sport="nfl" />;
  const games = (
    <DeskApp
      initial={await getDeskOrEmpty()}
      page="home"
      burgundyPreview={framed}
    />
  );
  // The classic game list owns its open-game history. Only the tabbed version
  // needs a live search-param subscriber when a member changes tabs in place.
  return framed ? <ResearchEntry sport="nfl">{games}</ResearchEntry> : games;
}
