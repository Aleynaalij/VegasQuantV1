"use client";
import { Shell } from "@/components/ui";
import { PropRowItem, slipLeg } from "@/components/nba-props-board";
import { LaySlipDock, useLaySlip } from "@/components/lay-slip";
import { ROWS } from "@/components/home3/design-fixture";
import "@/app/nba-research-tab.css";
import "@/app/nba-props-board.css";
import "@/app/lay-slip.css";

// Design review only (/design-preview/lays): Build a Lay with synthetic rows. Not real projections.
export default function DesignLays() {
  const slip = useLaySlip();
  return (
    <Shell active="lays">
      <h1 className="lay-title">Build a lay</h1>
      <section className="lay-builder">
        <div className="pf">
          <header className="pf-head">
            <p className="pf-kicker">Build a lay · NBA props</p>
            <h2 className="pf-title">Pick your legs</h2>
            <p className="pf-note">
              Tap + to add a prop to your slip, tap a player for the full
              breakdown.
            </p>
          </header>
          <ul className="pf-list">
            {ROWS.map((r) => (
              <PropRowItem
                key={r.key}
                r={r}
                onOpen={() => {}}
                add={{
                  on: slip.legs.some((l) => l.key === r.key),
                  selected: slip.legs.find((l) => l.key === r.key)?.side,
                  toggle: (choice) => {
                    const leg = slipLeg(r, choice);
                    if (leg) slip.toggle(leg);
                  },
                }}
              />
            ))}
          </ul>
          <LaySlipDock slip={slip} />
        </div>
      </section>
    </Shell>
  );
}
