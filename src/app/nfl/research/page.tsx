import { redirect } from "next/navigation";
import { researchOnDesk } from "@/lib/desk-research-route";

export const metadata = { title: "NFL Research Desk | Vegas Quant" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(researchOnDesk("nfl", await searchParams));
}
