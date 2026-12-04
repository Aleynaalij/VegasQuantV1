import { Suspense } from "react";
import { Shell } from "@/components/ui";
import ParlayWorkshop from "@/components/parlay-workshop";
import NbaPropsBoard from "@/components/nba-props-board";
import SavedPropLays from "@/components/saved-prop-lays";
import SoccerResearchPanel from "@/components/soccer-research-panel";
import SoccerLayBoard from "@/components/soccer-lay-board";
import "@/app/lay-slip.css";
export const metadata = { title: "Build a lay | Vegas Quant" };
export default function Page() {
  return (
    <Shell active="lays">
      <h1 className="lay-title">Build a lay</h1>
      {/* Tonight's Prop Finder rows with an add control; the slip floats above the tab bar. */}
      <section className="lay-builder" aria-label="Build from tonight's props">
        <Suspense fallback={null}>
          <NbaPropsBoard builder />
        </Suspense>
      </section>
      {/* Slips saved from the builder above, kept on the account. */}
      <SavedPropLays />
      <SoccerResearchPanel />
      {process.env.VERCEL_ENV !== "production" && process.env.SOCCER_REVIEW === "1" && <SoccerLayBoard />}
      {/* The weekly NFL leg library keeps its existing save flow below. */}
      <section className="lay-saved" aria-labelledby="lay-saved-title">
        <h2 id="lay-saved-title" className="lay-saved-title">
          NFL legs
        </h2>
        <Suspense fallback={<p role="status">Loading your lays…</p>}>
          <ParlayWorkshop mode="parlays" />
        </Suspense>
      </section>
    </Shell>
  );
}
