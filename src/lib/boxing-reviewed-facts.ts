import type { Item } from "./combat-coverage";
import { foldName } from "./boxing-fighters";

export const JAN9_CARD_SOURCE =
  "https://www.mostvaluablepromotions.com/event/serrano-vs-falzon/";
const reviewDate = Date.parse("2026-12-26T00:00:00Z");
const cardDate = "2027-01-09";
const names = [
  ["Amanda Serrano", "Skye Falzon"],
  ["Oscar Collazo", "Joey Canoy"],
  ["Adelaida Ruiz", "LeAnna Cruz"],
  ["Elise Soto", "Mia Ellis"],
  ["Alexis Chaparro", "Daine Smikle"],
  ["Shurretta Metcalf", "Krystal Rosado"],
  ["Juanmita Lopez", "Mario Hernandez"],
  ["Jerryanis Morales", "Yadira Mendoza"],
] as const;
// Rivera's opponent is TBA, so do not represent that entry as a confirmed pairing.
const pair = (row: Item) => row.title.split(" vs. ").map(foldName);
const key = (values: string[]) => [...values].sort().join("|");

export function boxingCalendarWithReviewedCard(rows: Item[], now: number): Item[] {
  if (!(now >= reviewDate && now < Date.parse("2027-01-10T04:00:00Z"))) return rows;
  const reviewed = names.flatMap(([a,b]) => {
    const participants = [foldName(a), foldName(b)];
    // Keep a newer schedule conflict instead of overriding it with a historic review.
    if (rows.some(r => pair(r).some(n => participants.includes(n)) &&
        (r.date !== cardDate || key(pair(r)) !== key(participants) || !/san juan|puerto rico/i.test(r.detail)))) return [];
    return [{
      title: `${a} vs. ${b}`, date: cardDate,
      detail: "San Juan, Puerto Rico · MVP announced card (reviewed Dec 26)",
      url: JAN9_CARD_SOURCE,
    }];
  });
  const seen = new Set(reviewed.map(r => key(pair(r))));
  return [...rows.filter(r => !(r.date === cardDate && /san juan|puerto rico/i.test(r.detail) && seen.has(key(pair(r))))), ...reviewed]
    .sort((a,b) => a.date.localeCompare(b.date));
}

const records = [
  { name: "Skye Falzon", discipline: "Professional boxing", record: "12–2–0", date: "2026-12-26", source: "MVP event card (reviewed)", url: JAN9_CARD_SOURCE },
  { name: "Devin Haney", discipline: "Professional boxing", record: "34–0 · 15 KOs", date: "2026-12-19", source: "Top Rank post-fight report", url: "https://toprank.com/events/haney-vs-paro" },
  { name: "Cédric Doumbé", discipline: "Professional boxing", record: "2–0–0", date: "2026-12-24", source: "MVP post-fight event card", url: "https://www.mostvaluablepromotions.com/event/paul-vs-doumbe/" },
  { name: "Cédric Doumbé", discipline: "MMA", record: "6–1 · 6 KOs", date: "2026-11-10", source: "PFL press conference", url: "https://pflmma.com/index.php/news/most-valuable-promotions-christmas-eve-spectacle-jake-paul-vs-cdric-doumb-kickoff-press-conference-in-paris-quotes-photos" },
  { name: "Cédric Doumbé", discipline: "Kickboxing", record: "75–7–1 · 45 KOs", date: "2026-11-10", source: "PFL press conference", url: "https://pflmma.com/index.php/news/most-valuable-promotions-christmas-eve-spectacle-jake-paul-vs-cdric-doumb-kickoff-press-conference-in-paris-quotes-photos" },
] as const;
export function reviewedBoxingRecords(query: string) {
  const name = foldName(query);
  // Discovery follows the ordinary profile search; each returned row retains its own identity and discipline.
  return name ? records.filter(r => foldName(r.name).includes(name)) : [];
}
