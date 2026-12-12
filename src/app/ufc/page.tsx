import { Shell } from "@/components/ui";
import UfcDesk from "@/components/sport/ufc-desk";

export const metadata = {
  title: "UFC | Vegas Quant",
  description:
    "The UFC card with fighter headshots, tale of the tape and recent form, plus every sportsbook's lines on every fight for members.",
};
export default function Page() {
  return (
    <Shell active="home" ufc>
      <UfcDesk />
    </Shell>
  );
}
