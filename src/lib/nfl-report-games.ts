// Only game identifiers are needed to skip unrelated room requests.
export const reportGames = {
  GB: "5e6f94f7-ed46-44f0-9f1d-4a32ff94e187",
  NYG: "6e1f884a-e116-4279-8297-0ca55bc92af8",
} as const;
export function needsReports(gameId?: string) {
  return (
    gameId === undefined ||
    Object.values(reportGames).some((id) => id === gameId)
  );
}
