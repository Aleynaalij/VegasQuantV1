export const reportWindow = {
  checked: "2026-12-13T11:20:00Z",
  expires: "2026-12-16T05:00:00Z",
} as const;
export const week15Window = {
  checked: "2026-12-19T21:32:00Z",
  expires: "2026-12-23T05:00:00Z",
} as const;
// Opens when Week 15 closes (midnight Eastern); totals are through Week 15.
export const week16Window = {
  checked: "2026-12-23T05:00:00Z",
  expires: "2026-12-30T12:00:00Z",
} as const;
export const week17Window = {
  checked: "2026-12-30T12:02:33Z",
  expires: "2027-01-06T12:00:00Z",
} as const;
export function reportWeek(now: number) {
  for (const [week, window] of [
    [14, reportWindow],
    [15, week15Window],
    [16, week16Window],
    [17, week17Window],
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
export const week16Games = {
  HOUPHI: "81eb5122-fa19-4e8d-8f49-f967c66ad3a0",
  GBCHI: "2ec8584a-c7ec-4764-a200-6a88c85b2116",
  BUFDEN: "44b206e2-b8e1-412b-b8cb-4ed1f22ac1bf",
  LARSEA: "9b49a6fb-d05f-4e8c-a9c9-87b865f6eba9",
  CININD: "d8e3108f-bdc9-4e07-a687-4951ffce21c8",
  WSHMIN: "d3e94edf-d469-4f5e-99e5-9987337c5b9b",
  LACMIA: "fa69c0c2-7d65-40ed-8662-d008bdb7e411",
  TBATL: "c69fea14-ea80-4fad-8901-588a1d2acbfc",
  CARPIT: "a2ac1b0e-989e-47a3-81fe-bda1e6d677e7",
  ARINO: "eead7d9b-6d9f-4da1-b85e-e3f334197f3d",
  NENYJ: "61540d6c-f8d0-4e74-9286-4c83b9e2d3f8",
  CLEBAL: "6312b2eb-2a01-4216-b064-f0639480f574",
  TENLV: "8627fc2d-49b7-42fc-a117-43330fa7fbec",
  SFKC: "ecf04077-5220-451b-94ea-dec42fc72692",
  JAXDAL: "6fe8eb20-e77c-4c6c-bd77-c7f019de3884",
  NYGDET: "5846f793-488d-41e0-86ac-1398b1918465",
} as const;
export const week17Games = {
  BALCIN: "03614a03-4e11-45a4-9f0f-8c20f40aeb71",
  WSHJAX: "d3bc210c-8fc8-4e90-b714-4f58efaf07fa",
  KCLAC: "e4c1e34c-413c-4f0c-80bc-6590b4298942",
  LARTB: "32124912-5c6c-4df6-90cd-bfe5ae3ce608",
  BUFMIA: "e7e4bde1-0212-4f19-8228-b4fc6fd7790f",
  INDCLE: "a2ac6121-dd12-4129-b0cc-c39ba216e782",
  MINNYJ: "1ef28048-cf5f-4cc0-b2f2-f9b9f0838015",
  NOATL: "e4ae3f36-dbbb-452c-83f6-9bcad0ee5e07",
  NYGDAL: "2f0d8a0b-de27-436e-a28a-e10c43812a25",
  PITTEN: "11cbd12c-92f6-456d-9af2-67a530e56a95",
  SEACAR: "3b113670-7557-4798-9ee5-753c1cf4fac4",
  LVARI: "a9a2a60f-1865-4b3a-b34e-8f3baf83c3aa",
  DETCHI: "872d90c8-b1fc-487c-a4d2-aac06e40bdc7",
  PHISF: "b4cf4bdd-dcb3-406d-917e-f892aeb06654",
  DENNE: "5c0499ef-eaa5-4684-bb71-83fb0c211e60",
  HOUGB: "ef020e61-4bfc-43a4-8f3a-b2e5b9da8a7c",
} as const;
export function needsReports(gameId?: string, now?: number) {
  const week = now === undefined ? undefined : reportWeek(now);
  if (week === null) return false;
  const games =
    week === 17
      ? week17Games
      : week === 16
        ? week16Games
        : week === 15
          ? week15Games
          : week === 14
            ? reportGames
            : {
                ...reportGames,
                ...week15Games,
                ...week16Games,
                ...week17Games,
              };
  return (
    gameId === undefined || Object.values(games).some((id) => id === gameId)
  );
}
