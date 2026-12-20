import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { combinedPrice, fmtOdds, legPrice } from "@/lib/lay-slip";
import type { LaySlipApi } from "./lay-slip";
import s from "./nba-dashboard.module.css";

export default function Builder({
  active,
  now,
  dock,
}: {
  active: LaySlipApi["legs"];
  now: number;
  dock: ReactNode;
}) {
  const refPrice = combinedPrice(active, now);
  return (
    <section
      className={s.card + " " + s.builder}
      aria-label="Active slip builder"
    >
      <h2>
        Active slip builder · {active.length}{" "}
        {active.length === 1 ? "leg" : "legs"}
      </h2>
      <div className={s.body}>
        <ul>
          {active.map((l) => (
            <li key={l.key}>
              <span>
                <b>{l.player}</b>{" "}
                {l.inclusive ? l.line + "+" : l.side + " " + l.line} {l.stat}
                {!l.inclusive && " (" + fmtOdds(legPrice(l)) + ")"}
                <small>{l.game}</small>
              </span>
              <CheckCircle2 size={20} />
            </li>
          ))}
        </ul>
        {refPrice !== null && (
          <div className={s.stat}>
            Combined reference price <b>{fmtOdds(refPrice)}</b>
          </div>
        )}
      </div>
      {dock}
    </section>
  );
}
