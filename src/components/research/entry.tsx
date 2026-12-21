"use client";
import { Suspense, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { PropSport } from "@/lib/lay-slip";

function Waiting() {
  return (
    <div className="rd-wait" role="status">
      Opening research…
    </div>
  );
}

const Desk = dynamic(() => import("./research-desk-shell"), {
  loading: Waiting,
});
type Props = { sport: PropSport; children?: ReactNode };

function Route({ sport, children }: Props) {
  const params = useSearchParams();
  // Preserve the existing Dealer tiles, reports and tab navigation.
  if (
    children &&
    (params.get("tab") !== "research" || params.get("view") === "reports")
  )
    return children;
  const selected = params.get("sport");
  const active =
    selected === "nba" ||
    selected === "soccer" ||
    selected === "nhl" ||
    selected === "nfl"
      ? selected
      : sport;
  return <Desk key={active} sport={active} />;
}

export function ResearchEntry(props: Props) {
  return (
    <Suspense fallback={props.children ?? <Waiting />}>
      <Route {...props} />
    </Suspense>
  );
}
