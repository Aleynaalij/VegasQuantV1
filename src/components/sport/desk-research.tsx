"use client";
import type { ReactNode } from "react";
import { MessagesSquare } from "lucide-react";
import HomeDealer from "../home2/home-dealer";
import { DeskLink, DeskLinks } from "./desk-frame";

/** A desk's Research tab: The Dealer's latest for this sport as picture cards, then the deeper pages. */
export default function DeskResearch({
  sport,
  children,
}: {
  sport: string;
  /** Extra link tiles for this sport's deeper pages. */
  children?: ReactNode;
}) {
  // The Dealer RPC accepts soccer, but the Zone filter only accepts app-wide sports.
  const zone = sport === "soccer" ? "/community" : `/community?sport=${sport}`;
  return (
    <>
      <div className="desk-subhead">
        <h2>From The Dealer</h2>
      </div>
      <HomeDealer sport={sport} zoneHref={zone} variant="tiles" />
      <DeskLinks>
        <DeskLink
          href={zone}
          icon={MessagesSquare}
          title="The Zone"
          note={sport === "soccer" ? "All sports" : "Every post for this sport"}
        />
        {children}
      </DeskLinks>
    </>
  );
}
