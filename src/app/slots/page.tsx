import { redirect } from "next/navigation";

// VQ Slots was retired (Mike, Dec 8). next.config.ts sends /slots Home with an HTTP
// redirect; this page is only the fallback if that rule is ever bypassed.
export default function SlotsPage() {
  redirect("/");
}
