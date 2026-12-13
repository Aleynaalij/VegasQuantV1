export const reportWindow = {
  checked: "2026-12-13T11:20:00Z",
  expires: "2026-12-16T05:00:00Z",
} as const;
export function reportsActive(now: number) {
  return (
    now >= Date.parse(reportWindow.checked) &&
    now < Date.parse(reportWindow.expires)
  );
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
export function needsReports(gameId?: string) {
  return (
    gameId === undefined ||
    Object.values(reportGames).some((id) => id === gameId)
  );
}
