// Server release artifact. Only public factual references belong here.
// Approval is external to the request. No client-selectable batch or write API.
import {
  reportGames,
  reportWindow,
  week15Window,
  week15Games,
  week16Window,
  week16Games,
  week17Window,
  week17Games,
  reportWeek,
} from "./nfl-report-games";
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
const matches15 = {
  SEAPHI: {
    event: "401873125",
    slug: "sea-phi-2026-2-15",
    kickoff: "2026-12-19T22:00:00.000Z",
  },
  MIAGB: {
    event: "401873133",
    slug: "mia-gb-2026-2-15",
    kickoff: "2026-12-20T18:00:00.000Z",
  },
  INDTEN: {
    event: "401873131",
    slug: "ind-ten-2026-2-15",
    kickoff: "2026-12-20T18:00:00.000Z",
  },
  CLENYG: {
    event: "401873130",
    slug: "cle-nyg-2026-2-15",
    kickoff: "2026-12-20T18:00:00.000Z",
  },
  NOTB: {
    event: "401873134",
    slug: "no-tb-2026-2-15",
    kickoff: "2026-12-20T18:00:00.000Z",
  },
  NYJARI: {
    event: "401873135",
    slug: "nyj-ari-2026-2-15",
    kickoff: "2026-12-20T21:05:00.000Z",
  },
  DALLAR: {
    event: "401873136",
    slug: "dal-lar-2026-2-15",
    kickoff: "2026-12-20T21:25:00.000Z",
  },
  DETMIN: {
    event: "401873138",
    slug: "det-min-2026-2-15",
    kickoff: "2026-12-21T01:20:00.000Z",
  },
  NEKC: {
    event: "401873139",
    slug: "ne-kc-2026-2-15",
    kickoff: "2026-12-22T01:15:00.000Z",
  },
} as const;
export const week15Release = {
  task: "nfl-2026-w15-reported",
  assigned: "Codex",
  approved: "2026-12-19",
  ...week15Window,
  source: "Action Network",
  url: "https://www.actionnetwork.com/nfl/2026-nfl-contract-incentives-milestones-tracker-player-props-odds",
} as const;
const matches16 = {
  HOUPHI: {
    event: "401873140",
    slug: "hou-phi-2026-2-16",
    kickoff: "2026-12-25T01:15:00.000Z",
  },
  GBCHI: {
    event: "401873141",
    slug: "gb-chi-2026-2-16",
    kickoff: "2026-12-25T18:00:00.000Z",
  },
  BUFDEN: {
    event: "401873142",
    slug: "buf-den-2026-2-16",
    kickoff: "2026-12-25T21:30:00.000Z",
  },
  LARSEA: {
    event: "401873143",
    slug: "lar-sea-2026-2-16",
    kickoff: "2026-12-26T01:15:00.000Z",
  },
  CININD: {
    event: "401873145",
    slug: "cin-ind-2026-2-16",
    kickoff: "2026-12-26T21:30:00.000Z",
  },
  WSHMIN: {
    event: "401873147",
    slug: "wsh-min-2026-2-16",
    kickoff: "2026-12-27T01:00:00.000Z",
  },
  LACMIA: {
    event: "401873150",
    slug: "lac-mia-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  TBATL: {
    event: "401873146",
    slug: "tb-atl-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  CARPIT: {
    event: "401873144",
    slug: "car-pit-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  ARINO: {
    event: "401873148",
    slug: "ari-no-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  NENYJ: {
    event: "401873151",
    slug: "ne-nyj-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  CLEBAL: {
    event: "401873149",
    slug: "cle-bal-2026-2-16",
    kickoff: "2026-12-27T18:00:00.000Z",
  },
  TENLV: {
    event: "401873152",
    slug: "ten-lv-2026-2-16",
    kickoff: "2026-12-27T21:05:00.000Z",
  },
  SFKC: {
    event: "401873153",
    slug: "sf-kc-2026-2-16",
    kickoff: "2026-12-27T21:25:00.000Z",
  },
  JAXDAL: {
    event: "401873154",
    slug: "jax-dal-2026-2-16",
    kickoff: "2026-12-28T01:20:00.000Z",
  },
  NYGDET: {
    event: "401873155",
    slug: "nyg-det-2026-2-16",
    kickoff: "2026-12-29T01:15:00.000Z",
  },
} as const;
// Season milestones: Action Network record targets (through Week 14) with
// totals advanced to Week 15 from ESPN box scores. Out players excluded;
// NE and KC held back because their Week 15 game was not final at review.
export const week16Release = {
  task: "nfl-2026-w16-reported",
  assigned: "Claude",
  approved: "2026-12-21",
  ...week16Window,
  source: "Action Network",
  url: week15Release.url,
} as const;
type Target = [ReportedBaseline["metric"], number, number, string?];
type Group<T extends string = keyof typeof reportGames> = {
  condition?: string;
  cleared?: boolean;
  player: string;
  slug: string;
  team: string;
  athlete?: string;
  room?: T;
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
const week15Groups: Group<keyof typeof week15Games>[] = [
  {
    player: "Emanuel Wilson",
    slug: "emanuel-wilson",
    team: "SEA",
    room: "SEAPHI",
    athlete: "4887558",
    targets: [["rushingYards", 600, 562]],
  },
  {
    player: "Isaiah Likely",
    slug: "isaiah-likely",
    team: "NYG",
    room: "CLENYG",
    athlete: "4361050",
    targets: [["receivingTouchdowns", 10, 9]],
  },
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    room: "MIAGB",
    athlete: "4248528",
    targets: [["receivingYards", 1200, 1132]],
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "NOTB",
    athlete: "4361370",
    targets: [["receivingYards", 1200, 1150]],
  },
  {
    player: "Jacob Martin",
    slug: "jake-martin",
    team: "TEN",
    room: "INDTEN",
    targets: [["sacks", 10, 9.5]],
  },
  {
    player: "Tyler Allgeier",
    slug: "tyler-allgeier",
    team: "ARI",
    room: "NYJARI",
    athlete: "4373626",
    targets: [["rushingYards", 650, 630]],
  },
  {
    player: "Ryan Flournoy",
    slug: "ryan-flournoy",
    team: "DAL",
    room: "DALLAR",
    athlete: "5083754",
    targets: [["receivingYards", 550, 510]],
    condition: "Dallas must also make the playoffs.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "DETMIN",
    athlete: "4036133",
    targets: [
      ["receivingYards", 600, 572],
      ["receptions", 60, 55],
    ],
  },
  {
    player: "Hunter Henry",
    slug: "hunter-henry",
    team: "NE",
    room: "NEKC",
    athlete: "3046439",
    targets: [["receptions", 50, 44]],
  },
];
// NFL gamebook ac414151-4feb-11f1-abca-2c54536568a9, Seattle rushing.
// Timestamp is the review time, never backdate into a pregame replay.
const week15Finals: typeof finals = {
  "4887558": {
    event: "401873125",
    posted: "2026-12-20T13:07:00Z",
    credits: { rushingYards: 49 },
  },
};
const week16Groups: Group<keyof typeof week16Games>[] = [
  {
    player: "Trey McBride",
    slug: "trey-mcbride",
    team: "ARI",
    room: "ARINO",
    athlete: "4361307",
    targets: [["receptions", 103, 102, "Anquan Boldin (2005)"]],
  },
  {
    player: "Derrick Henry",
    slug: "derrick-henry",
    team: "BAL",
    room: "CLEBAL",
    athlete: "3043078",
    targets: [["rushingTouchdowns", 14, 13, "Gus Edwards (2023)"]],
  },
  {
    player: "Zay Flowers",
    slug: "zay-flowers",
    team: "BAL",
    room: "CLEBAL",
    athlete: "4429615",
    targets: [
      ["receptions", 78, 72, "Zay Flowers (2023)"],
      ["receivingYards", 1060, 1043, "Zay Flowers (2024)"],
    ],
  },
  {
    player: "James Cook",
    slug: "james-cook",
    team: "BUF",
    room: "BUFDEN",
    athlete: "4379399",
    targets: [
      ["rushingYards", 1488, 1441, "Thurman Thomas (1992)"],
      ["rushingTouchdowns", 14, 13, "Travis Henry (2002)"],
    ],
  },
  {
    player: "Josh Allen",
    slug: "josh-allen",
    team: "BUF",
    room: "BUFDEN",
    athlete: "3918298",
    targets: [
      ["rushingTouchdowns", 13, 12, "O.J. Simpson (1973)"],
      ["passingTouchdowns", 26, 24, "Josh Allen (2025)"],
    ],
  },
  {
    player: "Bryce Young",
    slug: "bryce-young",
    team: "CAR",
    room: "CARPIT",
    athlete: "4685720",
    targets: [["passingYards", 3870, 3862, "Cam Newton (2012)"]],
  },
  {
    player: "Chuba Hubbard",
    slug: "chuba-hubbard",
    team: "CAR",
    room: "CARPIT",
    athlete: "4241416",
    targets: [["rushingYards", 1388, 1354, "Christian McCaffrey (2019)"]],
  },
  {
    player: "Tetairoa McMillan",
    slug: "tetairoa-mcmillan",
    team: "CAR",
    room: "CARPIT",
    athlete: "4685472",
    targets: [["receivingYards", 1167, 1144, "Steve Smith Sr. (2006)"]],
  },
  {
    player: "D'Andre Swift",
    slug: "d-andre-swift",
    team: "CHI",
    room: "GBCHI",
    athlete: "4259545",
    targets: [["rushingTouchdowns", 13, 12, "Rick Casares (1956)"]],
  },
  {
    player: "Ja'Marr Chase",
    slug: "ja-marr-chase",
    team: "CIN",
    room: "CININD",
    athlete: "4362628",
    targets: [
      ["receptions", 99, 98, "A.J. Green (2013)"],
      ["receivingYards", 1298, 1297, "A.J. Green (2015)"],
    ],
  },
  {
    player: "Joe Burrow",
    slug: "joe-burrow",
    team: "CIN",
    room: "CININD",
    athlete: "3915511",
    targets: [
      ["passingYards", 4036, 4016, "Carson Palmer (2006)"],
      ["passingTouchdowns", 33, 32, "Carson Palmer (2005)"],
    ],
  },
  {
    player: "CeeDee Lamb",
    slug: "ceedee-lamb",
    team: "DAL",
    room: "JAXDAL",
    athlete: "4241389",
    targets: [
      ["receptions", 108, 102, "CeeDee Lamb (2022)"],
      ["receivingYards", 1383, 1362, "Dez Bryant (2012)"],
    ],
  },
  {
    player: "Dak Prescott",
    slug: "dak-prescott",
    team: "DAL",
    room: "JAXDAL",
    athlete: "2577417",
    targets: [
      ["passingYards", 3886, 3714, "Dak Prescott (2018)"],
      ["passingTouchdowns", 29, 28, "Tony Romo (2012)"],
    ],
  },
  {
    player: "Javonte Williams",
    slug: "javonte-williams",
    team: "DAL",
    room: "JAXDAL",
    athlete: "4361579",
    targets: [["rushingTouchdowns", 13, 12, "Emmitt Smith (1991)"]],
  },
  {
    player: "Amon-Ra St. Brown",
    slug: "amon-ra-st-brown",
    team: "DET",
    room: "NYGDET",
    athlete: "4374302",
    targets: [["receptions", 100, 96, "Golden Tate (2014)"]],
  },
  {
    player: "Jahmyr Gibbs",
    slug: "jahmyr-gibbs",
    team: "DET",
    room: "NYGDET",
    athlete: "4429795",
    targets: [
      ["rushingYards", 1471, 1470, "Barry Sanders (1989)"],
      ["rushingTouchdowns", 21, 19, "Larry Johnson (2005)"],
    ],
  },
  {
    player: "Trevor Lawrence",
    slug: "trevor-lawrence",
    team: "JAX",
    room: "JAXDAL",
    athlete: "4360310",
    targets: [["passingTouchdowns", 24, 23, "Blake Bortles (2016)"]],
  },
  {
    player: "C.J. Stroud",
    slug: "c-j-stroud",
    team: "HOU",
    room: "HOUPHI",
    athlete: "4432577",
    targets: [["passingYards", 3853, 3729, "Deshaun Watson (2019)"]],
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "ARINO",
    athlete: "4361370",
    targets: [
      ["receptions", 89, 86, "Reggie Bush (2006)"],
      ["receivingYards", 1266, 1254, "Joe Horn (2001)"],
    ],
  },
  {
    player: "Malik Nabers",
    slug: "malik-nabers",
    team: "NYG",
    room: "NYGDET",
    athlete: "4595348",
    targets: [["receptions", 87, 84, "Victor Cruz (2012)"]],
  },
  {
    player: "Jaxon Smith-Njigba",
    slug: "jaxon-smith-njigba",
    team: "SEA",
    room: "LARSEA",
    athlete: "4430878",
    targets: [
      ["receptions", 101, 100, "Tyler Lockett (2020)"],
      ["receivingYards", 1636, 1613, "Torry Holt (2000)"],
      ["receivingTouchdowns", 16, 15, "Dwayne Bowe (2010)"],
    ],
  },
  {
    player: "Brock Purdy",
    slug: "brock-purdy",
    team: "SF",
    room: "SFKC",
    athlete: "4361741",
    targets: [["passingTouchdowns", 33, 32, "Jeff Garcia (2001)"]],
  },
];
// Owner assignment to Codex for the NFL Desk. Keep the earlier milestone
// release reproducible. The review instant gates only these contract terms.
export const incentiveReview16 = Date.parse("2026-12-23T12:02:30Z");
const incentives16: Group<keyof typeof week16Games>[] = [
  {
    player: "Hunter Henry",
    slug: "hunter-henry",
    team: "NE",
    room: "NENYJ",
    athlete: "3046439",
    targets: [["receptions", 50, 49]],
    condition: "Separate reception tiers.",
  },
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    room: "GBCHI",
    athlete: "4248528",
    targets: [
      ["receivingYards", 1200, 1188],
      ["receptions", 75, 72],
      ["receivingTouchdowns", 12, 11],
    ],
    condition: "Salary escalator · highest tier per stat.",
  },
  {
    player: "Isaiah Likely",
    slug: "isaiah-likely",
    team: "NYG",
    room: "NYGDET",
    athlete: "4361050",
    targets: [
      ["receivingTouchdowns", 10, 9],
      ["receivingYards", 850, 783],
      ["receptions", 80, 73],
    ],
    condition: "Highest tier per stat.",
  },
  {
    player: "Ryan Flournoy",
    slug: "ryan-flournoy",
    team: "DAL",
    room: "JAXDAL",
    athlete: "5083754",
    targets: [
      ["receivingYards", 550, 542],
      ["receptions", 55, 48],
    ],
    condition:
      "Dallas must also make the playoffs. Alternative thresholds do not stack.",
  },
  {
    player: "Jacob Martin",
    slug: "jake-martin",
    team: "TEN",
    room: "TENLV",
    targets: [["sacks", 10, 9.5]],
    condition: "Highest tier only · Dec 20 final, no live credit.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "WSHMIN",
    athlete: "4036133",
    targets: [
      ["receptions", 70, 61],
      ["receivingYards", 725, 604],
    ],
    condition: "Highest tier per stat.",
  },
  {
    player: "Tyler Allgeier",
    slug: "tyler-allgeier",
    team: "ARI",
    room: "ARINO",
    athlete: "4373626",
    targets: [["rushingYards", 750, 678]],
    condition: "Higher tier value requires a playoff berth.",
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "ARINO",
    athlete: "4361370",
    targets: [["receptions", 101, 86]],
    condition: "Salary escalator · separate reception target.",
  },
  {
    player: "Emanuel Wilson",
    slug: "emanuel-wilson",
    team: "SEA",
    room: "LARSEA",
    athlete: "4887558",
    targets: [["rushingYards", 800, 611]],
    condition: "Highest tier only.",
  },
  // Added Dec 23: terms from the Action Network Week 16 tracker, totals
  // through Week 15 from ESPN game logs.
  {
    player: "Kenneth Walker III",
    slug: "kenneth-walker-iii",
    team: "KC",
    room: "SFKC",
    athlete: "4567048",
    targets: [["scrimmageYards", 1350, 1337]],
    condition: "Rushing plus receiving yards · highest tier only.",
  },
  {
    player: "Jonathan Taylor",
    slug: "jonathan-taylor",
    team: "IND",
    room: "CININD",
    athlete: "4242335",
    targets: [["scrimmageYards", 1500, 1366]],
    condition:
      "Rushing plus receiving yards · a playoff berth adds a second tier.",
  },
  {
    player: "Khalil Shakir",
    slug: "khalil-shakir",
    team: "BUF",
    room: "BUFDEN",
    athlete: "4373678",
    targets: [
      ["receivingYards", 900, 860],
      ["receivingTouchdowns", 5, 4],
    ],
    condition: "Salary escalator · highest tier per stat.",
  },
  {
    player: "Noah Gray",
    slug: "noah-gray",
    team: "KC",
    room: "SFKC",
    athlete: "4240472",
    targets: [["receptions", 30, 28]],
    condition: "Highest tier only.",
  },
  {
    player: "Tommy Tremble",
    slug: "tommy-tremble",
    team: "CAR",
    room: "CARPIT",
    athlete: "4372780",
    targets: [
      ["receivingYards", 500, 427],
      ["receptions", 50, 42],
    ],
    condition: "Each tier pays on its own.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "WSHMIN",
    athlete: "4036133",
    targets: [["totalTouchdowns", 6, 5]],
    condition: "Rushing plus receiving TDs · highest tier only.",
  },
  // Frozen Week 15 results never take an additional Week 16 box credit.
  {
    player: "Emanuel Wilson",
    slug: "emanuel-wilson",
    team: "SEA",
    room: "LARSEA",
    athlete: "4887558",
    targets: [["rushingYards", 600, 611]],
    cleared: true,
    condition: "Reached Dec 19 · highest tier only.",
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "ARINO",
    athlete: "4361370",
    targets: [["receivingYards", 1200, 1254]],
    cleared: true,
    condition: "Reached Dec 20 · salary escalator.",
  },
  {
    player: "Tyler Allgeier",
    slug: "tyler-allgeier",
    team: "ARI",
    room: "ARINO",
    athlete: "4373626",
    targets: [["rushingYards", 650, 678]],
    cleared: true,
    condition: "Reached Dec 20 · higher value requires a playoff berth.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "WSHMIN",
    athlete: "4036133",
    targets: [
      ["receivingYards", 600, 604],
      ["receptions", 60, 61],
    ],
    cleared: true,
    condition: "Reached Dec 20 · highest tier per stat.",
  },
];

const matches17 = {
  BALCIN: {
    event: "401873156",
    slug: "bal-cin-2026-2-17",
    kickoff: "2027-01-01T01:15:00.000Z",
  },
  WSHJAX: {
    event: "401873160",
    slug: "wsh-jax-2026-2-17",
    kickoff: "2027-01-02T21:30:00.000Z",
  },
  KCLAC: {
    event: "401873158",
    slug: "kc-lac-2026-2-17",
    kickoff: "2027-01-03T01:00:00.000Z",
  },
  LARTB: {
    event: "401873159",
    slug: "lar-tb-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  BUFMIA: {
    event: "401873161",
    slug: "buf-mia-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  INDCLE: {
    event: "401873162",
    slug: "ind-cle-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  MINNYJ: {
    event: "401873163",
    slug: "min-nyj-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  NOATL: {
    event: "401873164",
    slug: "no-atl-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  NYGDAL: {
    event: "401873165",
    slug: "nyg-dal-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  PITTEN: {
    event: "401873166",
    slug: "pit-ten-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  SEACAR: {
    event: "401873167",
    slug: "sea-car-2026-2-17",
    kickoff: "2027-01-03T18:00:00.000Z",
  },
  LVARI: {
    event: "401873168",
    slug: "lv-ari-2026-2-17",
    kickoff: "2027-01-03T21:05:00.000Z",
  },
  DETCHI: {
    event: "401873169",
    slug: "det-chi-2026-2-17",
    kickoff: "2027-01-03T21:25:00.000Z",
  },
  PHISF: {
    event: "401873170",
    slug: "phi-sf-2026-2-17",
    kickoff: "2027-01-03T21:25:00.000Z",
  },
  DENNE: {
    event: "401873157",
    slug: "den-ne-2026-2-17",
    kickoff: "2027-01-04T01:20:00.000Z",
  },
  HOUGB: {
    event: "401873171",
    slug: "hou-gb-2026-2-17",
    kickoff: "2027-01-05T01:15:00.000Z",
  },
} as const;
export const week17Release = {
  task: "nfl-2026-w17-reported",
  assigned: "Codex",
  approved: "2026-12-30",
  ...week17Window,
  source: "Action Network",
  url: "https://images.actionnetwork.com/blog/2026/12/nfl_incentives_records_wk17.html?v=a1",
} as const;

// NFL regular-season logs through Week 16, including Dec 28. Dates refer
// to first statistical crossings. No fresh box counts toward a closed row.
const incentives17: Group<keyof typeof week17Games>[] = [
  {
    player: "Tyler Allgeier",
    slug: "tyler-allgeier",
    team: "ARI",
    room: "LVARI",
    athlete: "4373626",
    targets: [["rushingYards", 750, 749]],
    condition:
      "Highest tier only. Arizona eliminated, playoff uplift unavailable.",
  },
  {
    player: "Noah Gray",
    slug: "noah-gray",
    team: "KC",
    room: "KCLAC",
    athlete: "4240472",
    targets: [["receptions", 30, 29]],
    condition: "Highest tier only.",
  },
  {
    player: "Jacob Martin",
    slug: "jake-martin",
    team: "TEN",
    room: "PITTEN",
    targets: [["sacks", 10, 9.5]],
    condition: "Dec 27 final · highest tier only · no live credit.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "MINNYJ",
    athlete: "4036133",
    targets: [
      ["receptions", 70, 67],
      ["receivingYards", 725, 658],
      ["totalTouchdowns", 6, 5],
    ],
    condition:
      "Highest tier per stat. Total TDs combine rushing and receiving.",
  },
  {
    player: "Hunter Henry",
    slug: "hunter-henry",
    team: "NE",
    room: "DENNE",
    athlete: "3046439",
    targets: [["receptions", 55, 51]],
    condition: "Separate reception tiers.",
  },
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    room: "HOUGB",
    athlete: "4248528",
    targets: [
      ["receivingTouchdowns", 12, 11],
      ["receptions", 85, 76],
    ],
    condition: "Salary escalator · highest tier per stat.",
  },
  {
    player: "Khalil Shakir",
    slug: "khalil-shakir",
    team: "BUF",
    room: "BUFMIA",
    athlete: "4373678",
    targets: [
      ["receivingYards", 1000, 963],
      ["receivingTouchdowns", 6, 5],
    ],
    condition: "Salary escalator · highest tier per stat.",
  },
  {
    player: "Jonathan Taylor",
    slug: "jonathan-taylor",
    team: "IND",
    room: "INDCLE",
    athlete: "4242335",
    targets: [["scrimmageYards", 1500, 1431]],
    condition:
      "Rushing plus receiving · Indianapolis eliminated, playoff tier unavailable.",
  },
  {
    player: "Kenneth Walker III",
    slug: "kenneth-walker-iii",
    team: "KC",
    room: "KCLAC",
    athlete: "4567048",
    targets: [["scrimmageYards", 1500, 1418]],
    condition: "Rushing plus receiving · highest tier only.",
  },
  {
    player: "Emanuel Wilson",
    slug: "emanuel-wilson",
    team: "SEA",
    room: "SEACAR",
    athlete: "4887558",
    targets: [["rushingYards", 800, 724]],
    condition: "Highest tier only.",
  },
  {
    player: "Tommy Tremble",
    slug: "tommy-tremble",
    team: "CAR",
    room: "SEACAR",
    athlete: "4372780",
    targets: [
      ["receptions", 50, 42],
      ["receivingYards", 500, 427],
    ],
    condition: "Independent receiving tiers.",
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "NOATL",
    athlete: "4361370",
    targets: [["receptions", 101, 89]],
    condition: "Salary escalator · separate reception target.",
  },
  {
    player: "Isaiah Likely",
    slug: "isaiah-likely",
    team: "NYG",
    room: "NYGDAL",
    athlete: "4361050",
    targets: [
      ["receivingTouchdowns", 10, 10],
      ["receptions", 80, 80],
      ["receivingYards", 850, 879],
    ],
    cleared: true,
    condition: "Reached Dec 28 · highest tier per stat.",
  },
  {
    player: "Hunter Henry",
    slug: "hunter-henry",
    team: "NE",
    room: "DENNE",
    athlete: "3046439",
    targets: [["receptions", 50, 51]],
    cleared: true,
    condition: "Reached Dec 27 · separate reception tiers.",
  },
  {
    player: "Kenneth Walker III",
    slug: "kenneth-walker-iii",
    team: "KC",
    room: "KCLAC",
    athlete: "4567048",
    targets: [["scrimmageYards", 1350, 1418]],
    cleared: true,
    condition: "Reached Dec 27 · rushing plus receiving · highest tier only.",
  },
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    room: "HOUGB",
    athlete: "4248528",
    targets: [
      ["receptions", 75, 76],
      ["receivingYards", 1200, 1245],
    ],
    cleared: true,
    condition: "Reached Dec 25 · salary escalator · highest tier per stat.",
  },
  {
    player: "Khalil Shakir",
    slug: "khalil-shakir",
    team: "BUF",
    room: "BUFMIA",
    athlete: "4373678",
    targets: [
      ["receivingYards", 900, 963],
      ["receivingTouchdowns", 5, 5],
    ],
    cleared: true,
    condition: "Reached Dec 25 · salary escalator · highest tier per stat.",
  },
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    room: "MINNYJ",
    athlete: "4036133",
    targets: [
      ["receptions", 60, 67],
      ["receivingYards", 600, 658],
    ],
    cleared: true,
    condition: "Reached Dec 20 · highest tier per stat.",
  },
  {
    player: "Tyler Allgeier",
    slug: "tyler-allgeier",
    team: "ARI",
    room: "LVARI",
    athlete: "4373626",
    targets: [["rushingYards", 650, 749]],
    cleared: true,
    condition:
      "Reached Dec 20 · Arizona eliminated, playoff uplift unavailable.",
  },
  {
    player: "Chris Olave",
    slug: "chris-olave",
    team: "NO",
    room: "NOATL",
    athlete: "4361370",
    targets: [["receivingYards", 1200, 1333]],
    cleared: true,
    condition: "Reached Dec 20 · salary escalator.",
  },
  {
    player: "Emanuel Wilson",
    slug: "emanuel-wilson",
    team: "SEA",
    room: "SEACAR",
    athlete: "4887558",
    targets: [["rushingYards", 600, 724]],
    cleared: true,
    condition: "Reached Dec 19 · highest tier only.",
  },
];

const weeks = {
  14: { batch: release, groups, finals, url: sources[release.source] },
  15: {
    batch: week15Release,
    groups: week15Groups,
    finals: week15Finals,
    url: week15Release.url,
  },
  16: {
    batch: week16Release,
    groups: week16Groups,
    finals: {} as typeof finals,
    url: week16Release.url,
  },
  17: {
    batch: week17Release,
    groups: incentives17,
    finals: {} as typeof finals,
    url: week17Release.url,
  },
} as const;
export function reports(now: number) {
  const week = reportWeek(now);
  if (!week || nflContractSeason(now) !== 2026) return [];
  const { batch, url, ...picked } = weeks[week];

  const rooms = { ...matches, ...matches15, ...matches16, ...matches17 },
    ids = { ...reportGames, ...week15Games, ...week16Games, ...week17Games };
  const selected: Group<keyof typeof rooms>[] = [...picked.groups];
  if (week === 16 && now >= incentiveReview16) selected.push(...incentives16);
  return selected.flatMap(
    ({ player, slug, team, athlete, targets, room, condition, cleared }) =>
      targets.map(([metric, threshold, value, milestone]) => {
        const before =
          week === 16 && !milestone
            ? incentiveReview16
            : Date.parse(batch.checked);
        const done = athlete ? picked.finals[athlete] : undefined;
        const final =
          done &&
          room &&
          done.event === rooms[room].event &&
          now >= Date.parse(done.posted)
            ? done.credits[metric]
            : undefined;
        const match =
          room && !cleared && final === undefined
            ? { ...rooms[room], game: ids[room] }
            : null;
        const source =
          "https://www.nfl.com/players/" +
          slug +
          ([
            "ryan-flournoy",
            "jake-martin",
            "ty-johnson",
            "tommy-tremble",
            "treylon-burks",
          ].includes(slug)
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
                week,
                throughWeek: week - 1,
                at: before,
                before,
                event: match.event,
                game: match.game,
                slug: match.slug,
                start: Date.parse(match.kickoff),
              }
            : null;
        return {
          ...(condition ? { condition } : {}),
          id: [batch.task, athlete ?? slug, metric, threshold].join("-"),
          player,
          team,
          ...(athlete ? { athlete } : {}),
          metric,
          threshold,
          value: value + (final ?? 0),
          baseline,
          source,
          ...(milestone ? { milestone } : {}),
          // A final or snapshot-only row keeps its game room without a live counter.
          ...(room && (cleared || final !== undefined || !athlete)
            ? {
                settled: {
                  team,
                  game: ids[room],
                  start: Date.parse(rooms[room].kickoff),
                },
              }
            : {}),
          throughWeek:
            final !== undefined
              ? week
              : week === 14 && team === "MIN"
                ? 14
                : week - 1,
          publisher: batch.source,
          url,
          checked: before,
        };
      }),
  );
}
export type Report = ReturnType<typeof reports>[number];
