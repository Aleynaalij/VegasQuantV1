import { redirect } from "next/navigation";
import { researchOnDesk } from "@/lib/desk-research-route";
import { Suspense } from "react";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { Shell } from "@/components/ui";
import SoccerDesk from "@/components/sport/soccer-desk";

export const metadata = {
  title: "Soccer | Vegas Quant",
  description:
    "Soccer fixtures and results across 15 competitions, with Premier League odds and research.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The Research tab moved into the desk: forward old links there.
  const query = await searchParams;
  if (query.tab === "research") redirect(researchOnDesk("soccer", query));
  return (
    <Shell active="home" soccer>
      <Suspense fallback={<p role="status">Loading competitions…</p>}>
        <SoccerDesk framed={burgundyPresentationEnabled()} />
      </Suspense>
    </Shell>
  );
}
