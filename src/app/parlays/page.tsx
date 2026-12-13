import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import { Suspense } from "react";
import { Shell } from "@/components/ui";
import ParlayWorkshop from "@/components/parlay-workshop";
import BuildALayBoard from "@/components/build-a-lay-board";
import SavedPropLays from "@/components/saved-prop-lays";
import LaysTabs from "@/components/lays-tabs";
import "@/app/lay-slip.css";
export const metadata = { title: "Build a lay | Vegas Quant" };
export default function Page() {
  return (
    <Shell active="lays">
      <h1 className="lay-title">Build a lay</h1>
      <LaysTabs current="build" />
      {burgundyPresentationEnabled() && (
        <p className="burgundy-lay-intro">
          Find your selections, review the slip, then save it to your lays. Saving
          a lay does not place a wager.
        </p>
      )}
      {/* Tonight's Prop Finder rows with an add control; the slip floats above the tab bar. */}
      <section className="lay-builder" aria-label="Build from tonight's props">
        <Suspense fallback={null}>
          <BuildALayBoard />
        </Suspense>
      </section>
      {/* Saved: prop slips from the builder above, then the NFL leg lays (separate records). */}
      <div id="saved">
        <SavedPropLays />
      </div>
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
