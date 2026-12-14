// Server release artifact. Only public factual references belong here.
// Approval is external to the request. No client-selectable batch or write API.
import { reportGames, reportWindow } from "./nfl-report-games";
import type { ReportedBaseline } from "./nfl-counter";
import { nflContractSeason } from "./nfl-incentives";

export const sources = {
  "Action Network":
    "https://images.actionnetwork.com/blog/2026/12/nfl_incentives_records_wk14_dec9b.html?v=a1",
  Spotrac: "https://www.spotrac.com/nfl/contracts/incentives/_/year/2026",
} as const;
export const release = {
  task: "nfl-2026-w14-reported",
  assigned: "Codex",
  approved: "2026-12-13",
  ...reportWindow,
  source: "Action Network",
} as const;

const matches = {
  KCCIN: {
    event: "401873119",
    slug: "kc-cin-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  TENDET: {
    event: "401873117",
    slug: "ten-det-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  CHIMIA: {
    event: "401873111",
    slug: "chi-mia-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  HOUWSH: {
    event: "401873113",
    slug: "hou-wsh-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  NOCAR: {
    event: "401873115",
    slug: "no-car-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  TBBAL: {
    event: "401873116",
    slug: "tb-bal-2026-2-14",
    kickoff: "2026-12-13T18:00:00.000Z",
  },
  LARSF: {
    event: "401873120",
    slug: "lar-sf-2026-2-14",
    kickoff: "2026-12-13T21:25:00.000Z",
  },
  NYGSEA: {
    event: "401873121",
    slug: "nyg-sea-2026-2-14",
    kickoff: "2026-12-13T21:25:00.000Z",
  },
  BUFGB: {
    event: "401873122",
    slug: "buf-gb-2026-2-14",
    kickoff: "2026-12-14T01:20:00.000Z",
  },
  PITJAX: {
    event: "401873123",
    slug: "pit-jax-2026-2-14",
    kickoff: "2026-12-15T01:15:00.000Z",
  },
} as const;
type Target = [ReportedBaseline["metric"], number, number, string?];
type Group = {
  player: string;
  slug: string;
  team: string;
  athlete?: string;
  room?: keyof typeof reportGames;
  targets: Target[];
};
// Week 14 finals from the ESPN box score, applied once the game was final.
// The row then reads through Week 14 and stops the live counter.
export const finals: Record<
  string,
  {
    event: string;
    posted: string;
    credits: Partial<Record<ReportedBaseline["metric"], number>>;
  }
> = {
  "4361050": {
    event: matches.NYGSEA.event,
    posted: "2026-12-14T00:45:00Z",
    credits: { receptions: 7, receivingYards: 66, receivingTouchdowns: 1 },
  },
};
const groups: Group[] = [
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    room: "BUFGB",
    targets: [
      ["receivingTouchdowns", 10, 9],
      ["receivingYards", 1100, 1084],
      ["receptions", 75, 60],
    ],
    athlete: "4248528",
  },
  {
    player: "Isaiah Likely",
    slug: "isaiah-likely",
    team: "NYG",
    room: "NYGSEA",
    targets: [
      ["receivingYards", 750, 697],
      ["receptions", 70, 64],
      ["receivingTouchdowns", 10, 8],
    ],
    athlete: "4361050",
  },
  {
    player: "Ty Johnson",
    slug: "ty-johnson",
    team: "BUF",
    room: "BUFGB",
    targets: [["receivingYards", 300, 292]],
    athlete: "3915411",
  },
  {
    player: "Noah Fant",
    slug: "noah-fant",
    team: "NO",
    room: "NOCAR",
    targets: [["receivingTouchdowns", 5, 4]],
    athlete: "4036131",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    targets: [
      ["receivingYards", 600, 572],
      ["receptions", 52, 55],
    ],
    athlete: "4036133",
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "NOCAR",
    targets: [
      ["receivingYards", 1200, 1004],
      ["receptions", 101, 76],
    ],
    athlete: "4361370",
  },
  {
    player: "Noah Gray",
    slug: "noah-gray",
    team: "KC",
    room: "KCCIN",
    targets: [["receptions", 30, 24]],
    athlete: "4240472",
  },
  {
    player: "Khalil Shakir",
    slug: "khalil-shakir",
    team: "BUF",
    room: "BUFGB",
    targets: [
      ["receivingYards", 900, 662],
      ["receptions", 80, 46],
    ],
    athlete: "4373678",
  },
  {
    player: "Tommy Tremble",
    slug: "tommy-tremble",
    team: "CAR",
    room: "NOCAR",
    targets: [
      ["receptions", 40, 31],
      ["receivingYards", 400, 290],
    ],
    athlete: "4372780",
  },
  {
    player: "Treylon Burks",
    slug: "treylon-burks",
    team: "WSH",
    room: "HOUWSH",
    targets: [["receivingYards", 500, 384]],
    athlete: "4567156",
  },
  {
    player: "Stefon Diggs",
    slug: "stefon-diggs",
    team: "WSH",
    room: "HOUWSH",
    targets: [["receivingTouchdowns", 8, 6]],
    athlete: "2976212",
  },
  {
    player: "Chris Godwin Jr.",
    slug: "chris-godwin",
    team: "TB",
    room: "TBBAL",
    targets: [["receptions", 55, 41]],
    athlete: "3116165",
  },
  {
    player: "Carl Granderson",
    slug: "carl-granderson",
    team: "NO",
    targets: [["sacks", 12, 10.5]],
  },
  {
    player: "Chase Young",
    slug: "chase-young",
    team: "NO",
    targets: [["sacks", 12, 9]],
  },
  {
    player: "Jalen Carter",
    slug: "jalen-carter",
    team: "PHI",
    targets: [["sacks", 8, 6]],
  },
  {
    player: "Jahmyr Gibbs",
    slug: "jahmyr-gibbs",
    team: "DET",
    room: "TENDET",
    targets: [["rushingTouchdowns", 18, 17, "Jamaal Williams (2022)"]],
    athlete: "4429795",
  },
  {
    player: "Bryce Young",
    slug: "bryce-young",
    team: "CAR",
    room: "NOCAR",
    targets: [
      ["passingTouchdowns", 23, 22, "Cam Newton (2017)"],
      ["passingYards", 3396, 3210, "Cam Newton (2018)"],
    ],
    athlete: "4685720",
  },
  {
    player: "Jaxon Smith-Njigba",
    slug: "jaxon-smith-njigba",
    team: "SEA",
    room: "NYGSEA",
    targets: [["receivingTouchdowns", 12, 11, "Steve Largent (1983)"]],
    athlete: "4430878",
  },
  {
    player: "James Cook",
    slug: "james-cook",
    team: "BUF",
    room: "BUFGB",
    targets: [
      ["rushingYards", 1298, 1230, "Thurman Thomas (1990)"],
      ["rushingTouchdowns", 13, 12, "O.J. Simpson (1973)"],
    ],
    athlete: "4379399",
  },
  {
    player: "Brock Purdy",
    slug: "brock-purdy",
    team: "SF",
    room: "LARSF",
    targets: [["passingTouchdowns", 29, 27, "Joe Montana (1984)"]],
    athlete: "4361741",
  },
  {
    player: "Joe Burrow",
    slug: "joe-burrow",
    team: "CIN",
    room: "KCCIN",
    targets: [
      ["passingTouchdowns", 33, 30, "Carson Palmer (2005)"],
      ["passingYards", 3837, 3542, "Carson Palmer (2005)"],
    ],
    athlete: "3915511",
  },
  {
    player: "C.J. Stroud",
    slug: "c-j-stroud",
    team: "HOU",
    room: "HOUWSH",
    targets: [["passingTouchdowns", 27, 25, "Deshaun Watson (2018)"]],
    athlete: "4432577",
  },
  {
    player: "Trevor Lawrence",
    slug: "trevor-lawrence",
    team: "JAX",
    room: "PITJAX",
    targets: [["passingTouchdowns", 24, 22, "Blake Bortles (2016)"]],
    athlete: "4360310",
  },
  {
    player: "Chuba Hubbard",
    slug: "chuba-hubbard",
    team: "CAR",
    room: "NOCAR",
    targets: [["rushingTouchdowns", 13, 12, "Stephen Davis (2005)"]],
    athlete: "4241416",
  },
  {
    player: "Bucky Irving",
    slug: "bucky-irving",
    team: "TB",
    room: "TBBAL",
    targets: [["rushingTouchdowns", 11, 10, "James Wilder (1985)"]],
    athlete: "4596448",
  },
  {
    player: "D'Andre Swift",
    slug: "d-andre-swift",
    team: "CHI",
    room: "CHIMIA",
    targets: [["rushingTouchdowns", 12, 11, "Walter Payton (1984)"]],
    athlete: "4259545",
  },
];
export function reports(now: number) {
  const before = Date.parse(release.checked);
  if (
    !(now >= before && now < Date.parse(release.expires)) ||
    nflContractSeason(now) !== 2026
  )
    return [];
  return groups.flatMap(({ player, slug, team, athlete, targets, room }) =>
    targets.map(([metric, threshold, value, milestone]) => {
      const done = athlete ? finals[athlete] : undefined;
      const final =
        done && now >= Date.parse(done.posted)
          ? done.credits[metric]
          : undefined;
      const match =
        room && final === undefined
          ? { ...matches[room], game: reportGames[room] }
          : null;
      const source =
        "https://www.nfl.com/players/" +
        slug +
        (["ty-johnson", "tommy-tremble", "treylon-burks"].includes(slug)
          ? "/stats/logs/"
          : "/stats/logs/2026/");
      const baseline: ReportedBaseline | null =
        match && athlete
          ? {
              kind: "reported",
              team,
              season: 2026,
              metric,
              threshold,
              value,
              source,
              athlete,
              week: 14,
              throughWeek: 13,
              at: before,
              before,
              event: match.event,
              game: match.game,
              slug: match.slug,
              start: Date.parse(match.kickoff),
            }
          : null;
      return {
        id: [release.task, athlete ?? slug, metric, threshold].join("-"),
        player,
        team,
        ...(athlete ? { athlete } : {}),
        metric,
        threshold,
        value: value + (final ?? 0),
        baseline,
        source,
        ...(milestone ? { milestone } : {}),
        // A finalized row keeps its game room without a live counter.
        ...(room && final !== undefined
          ? {
              settled: {
                team,
                game: reportGames[room],
                start: Date.parse(matches[room].kickoff),
              },
            }
          : {}),
        throughWeek: team === "MIN" || final !== undefined ? 14 : 13,
        publisher: release.source,
        url: sources[release.source],
        checked: before,
      };
    }),
  );
}
export type Report = ReturnType<typeof reports>[number];
