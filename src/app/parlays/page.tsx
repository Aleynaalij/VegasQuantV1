import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { Suspense } from "react";
import { Shell } from "@/components/ui";
import ParlayWorkshop from "@/components/parlay-workshop";
import BuildALayBoard from "@/components/build-a-lay-board";
import SavedPropLays from "@/components/saved-prop-lays";
import "@/app/lay-slip.css";
export const metadata = { title: "Build a lay | Vegas Quant" };
export default function Page() {
  return (
    <Shell active="lays">
      <h1 className="lay-title">Build a lay</h1>
      {burgundyPresentationEnabled() && (
        <p className="burgundy-lay-intro">
          Find your selections, review the slip, then save it to My Lays. Saving
          a lay does not place a wager.
        </p>
      )}
      {/* Tonight's Prop Finder rows with an add control; the slip floats above the tab bar. */}
      <section className="lay-builder" aria-label="Build from tonight's props">
        <Suspense fallback={null}>
          <BuildALayBoard />
        </Suspense>
      </section>
      {/* Slips saved from the builder above, kept on the account. */}
      <SavedPropLays />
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
