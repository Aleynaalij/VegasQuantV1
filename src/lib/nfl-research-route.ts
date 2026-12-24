/**
 * NFL research lives on the NFL desk, under the selected game. Old research
 * links (/nfl/research, /nfl?tab=research) keep every filter (q, player,
 * market, sort…) and land on the research section, or on the Dealer reports
 * for ?view=reports.
 */
export function researchOnDesk(
  query: Record<string, string | string[] | undefined>,
) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query))
    if (k !== "tab" && k !== "view")
      for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v])
        p.append(k, x);
  const search = p.toString();
  return (
    "/nfl" +
    (search ? "?" + search : "") +
    (query.view === "reports" ? "#nfl-reports" : "#nfl-research")
  );
}
