import { redirect } from "next/navigation";
import { researchOnDesk } from "@/lib/desk-research-route";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { getDeskOrEmpty } from "@/lib/data";
import DeskApp from "@/components/desk";
export const dynamic = "force-dynamic";
export const metadata = { title: "NFL desk | Vegas Quant" };
/** The NFL desk (formerly the root page). "/" is the neutral lobby. */
export default async function NflDesk({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // The Research tab moved into the Games tab: forward old links there.
  if (query.tab === "research") redirect(researchOnDesk("nfl", query));
  return (
    <DeskApp
      initial={await getDeskOrEmpty()}
      page="home"
      burgundyPreview={burgundyPresentationEnabled()}
    />
  );
}
