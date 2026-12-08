import { redirect } from "next/navigation";

// VQ Slots was retired (Mike, Dec 8). Old links land on Home.
export default function SlotsPage() {
  redirect("/");
}
