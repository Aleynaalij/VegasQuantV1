// Soccer event props are research quotes only. NHL also records FanDuel snapshot membership.
export async function storeEventProps(
  sport: "nhl" | "soccer",
  saveNhlSnapshot: () => Promise<unknown>,
  saveBookQuotes: () => Promise<unknown>,
) {
  if (sport === "nhl") await saveNhlSnapshot();
  await saveBookQuotes();
}
