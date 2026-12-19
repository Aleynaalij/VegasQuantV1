export const reportWindow = {
  checked: "2026-12-13T11:20:00Z",
  expires: "2026-12-16T05:00:00Z",
} as const;
export const week15Window = {
  checked: "2026-12-19T21:32:00Z",
  expires: "2026-12-23T05:00:00Z",
} as const;
export function reportWeek(now: number) {
  for (const [week, window] of [
    [14, reportWindow],
    [15, week15Window],
  ] as const) {
    if (now >= Date.parse(window.checked) && now < Date.parse(window.expires))
      return week;
  }
  return null;
}
export function reportsActive(now: number) {
  return reportWeek(now) !== null;
}
export const reportGames = {
  KCCIN: "37419aad-7f7e-4fbc-b55e-f89be6787251",
  TENDET: "67a7ee46-632b-44b9-b036-0d6a57967252",
  CHIMIA: "3df8135d-74e1-4b10-b797-f918ad995e7c",
  HOUWSH: "dccbd893-1fe5-49d8-8698-f7b76b189694",
  NOCAR: "db644153-dea8-44f2-8f8b-c2f9677f0295",
  TBBAL: "dd6b6aef-8508-4773-8f02-177ebaf961f5",
  LARSF: "280b9d3d-fd72-4388-b7b8-caa784094c7c",
  NYGSEA: "6e1f884a-e116-4279-8297-0ca55bc92af8",
  BUFGB: "5e6f94f7-ed46-44f0-9f1d-4a32ff94e187",
  PITJAX: "6bab71e0-799d-4b0d-b5ad-9eceeca8889f",
} as const;
export const week15Games = {
  SEAPHI: "c960e13f-de83-4e78-af10-1143323a3491",
  MIAGB: "ea3f0505-6e3e-4086-9d0e-87b229e5d952",
  INDTEN: "ed9f7e0a-57e0-4626-831e-6bbd1f6a7885",
  CLENYG: "62d8c3f0-1d3a-4bc9-bbca-09f5f90a24d6",
  NOTB: "7abeeaae-de4f-4da9-ae2f-3a1a52b755e8",
  NYJARI: "1ad558b0-6404-4684-8512-6b5480d174f9",
  DALLAR: "da686b7d-5ac0-48ba-add1-76d7db49a7e7",
  DETMIN: "26418c9e-e883-448a-9461-3a57500cddcf",
  NEKC: "6c25254d-ef63-41ec-ae88-2f94a734ebcd",
} as const;
export function needsReports(gameId?: string, now?: number) {
  const week = now === undefined ? undefined : reportWeek(now);
  if (week === null) return false;
  const games =
    week === 15
      ? week15Games
      : week === 14
        ? reportGames
        : { ...reportGames, ...week15Games };
  return (
    gameId === undefined || Object.values(games).some((id) => id === gameId)
  );
}
