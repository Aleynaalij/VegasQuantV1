import { redirect } from "next/navigation";
import { researchOnDesk } from "@/lib/desk-research-route";
import "@/app/lay-slip.css";
import { burgundyPresentationEnabled } from "@/lib/burgundy-preview-policy";
import SportDesk from "@/components/sport/sport-desk";
import shared from "@/components/nfl-slate.module.css";
import desk from "@/components/nba-dashboard.module.css";
import style from "@/components/sport/nhl-dashboard.module.css";
import { Shell } from "@/components/ui";
export const metadata = {
  title: "NHL | Vegas Quant",
  description: "NHL games, FanDuel lines and Vegas Quant research.",
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // The Research tab moved into the desk: forward old links there.
  const query = await searchParams;
  if (query.tab === "research") redirect(researchOnDesk("nhl", query));
  const framed = burgundyPresentationEnabled();
  return (
    <>
      <div
        className={
          framed ? [shared.frame, desk.frame, style.frame].join(" ") : undefined
        }
      >
        <Shell
          active="home"
          sport="nhl"
          deskSearch={framed && <div id="nhl-search" className={desk.search} />}
          deskContext={
            framed && <span id="nhl-date" className={shared.context} />
          }
        >
          <SportDesk
            sport="nhl"
            burgundyShortcuts={framed}
            framed={burgundyPresentationEnabled()}
          />
        </Shell>
      </div>
    </>
  );
}
