import { Shell } from "@/components/ui";
import UfcDesk from "@/components/sport/ufc-desk";

export const metadata = {
  title: "UFC | Vegas Quant",
  description:
    "UFC fight cards and fighter research, plus available sportsbook prices for members.",
};
export default function Page() {
  return (
    <Shell active="home" ufc>
      <UfcDesk />
    </Shell>
  );
}
