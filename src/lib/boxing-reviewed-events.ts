import type { Item } from "./combat-coverage";

// Dated, manually verified promoter record; not a live feed or a settlement source.
// MVP event card reviewed 2026-12-26; event took place in Dubai on 2026-12-24.
export const DUBAI_RESULTS_SOURCE =
  "https://www.mostvaluablepromotions.com/event/paul-vs-doumbe/";
const eventDate = "2026-12-24";
const outcomes = [
  ["Cédric Doumbé", "Jake Paul", "KO"],
  ["Chantelle Cameron", "Mikaela Mayer", "UD"],
  ["Alistair Overeem", "Errol Zimmerman", "KO"],
  ["Tammara Thibeault", "Melinda Watpool", "TKO"],
  ["Jahmal Harvey", "Craig Morgan", "KO"],
  ["Skye Nicolson", "Narymane Benloucif Berche", "UD"],
  ["Mizuki Hiruta", "Stephanie Silva", "TKO"],
  ["Jhan Carlos Ubarnes", "Avious Griffin", "UD"],
  ["Yokasta Valle", "Brook Sibrian", "UD"],
  ["Nelvie Tiafack", "Sergio Sarabia", "TKO"],
  ["Luan Medeiros", "Keshan Jacoby Koaly", "UD"],
  ["Albina Moldazhanova", "Helene Connart", "TKO"],
  ["Pedro Conceição", "Noah Villaverde", "UD"],
  ["Anahit Aroyan", "Sharadene Fortuin", "UD"],
] as const;

export function boxingReviewedResults(now: number): Item[] {
  // Never expose this post-event snapshot as pre-event knowledge.
  if (!Number.isFinite(now) || now < Date.parse("2026-12-26T00:00:00Z")) return [];
  return outcomes.map(([winner, opponent, method]) => ({
    title: `${winner} def. ${opponent} · ${method}`,
    date: eventDate,
    detail: "Most Valuable Promotions · Dubai · Reviewed Dec 26, 2026",
    url: DUBAI_RESULTS_SOURCE,
  }));
}
