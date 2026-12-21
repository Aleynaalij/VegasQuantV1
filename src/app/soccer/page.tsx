import { ResearchEntry } from "@/components/research/entry";
import { Suspense } from "react";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { Shell } from "@/components/ui";
import SoccerDesk from "@/components/sport/soccer-desk";

export const metadata = {
  title: "Soccer | Vegas Quant",
  description:
    "Soccer fixtures and results across 15 competitions, with Premier League odds and research.",
};
export default function Page() {
  const framed = burgundyPresentationEnabled();
  const fixtures = (
    <Shell active="home" soccer>
      <Suspense fallback={<p role="status">Loading competitions…</p>}>
        <SoccerDesk framed={burgundyPresentationEnabled()} />
      </Suspense>
    </Shell>
  );
  return framed ? (
    <ResearchEntry sport="soccer">{fixtures}</ResearchEntry>
  ) : (
    fixtures
  );
}
