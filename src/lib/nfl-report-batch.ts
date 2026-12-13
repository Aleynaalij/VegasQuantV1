// Server release artifact. Only public factual references belong here.
// Approval is external to the request. No client-selectable batch or write API.
import { reportGames } from "./nfl-report-games";
import type { ReportedBaseline } from "./nfl-counter";
import { nflContractSeason } from "./nfl-incentives";

export const sources = {
  "Action Network":
    "https://images.actionnetwork.com/blog/2026/12/nfl_incentives_records_wk14_dec10.html?v=a1",
  Spotrac: "https://www.spotrac.com/nfl/contracts/incentives/_/year/2026",
} as const;
export const release = {
  task: "nfl-2026-w14-reported",
  assigned: "Codex",
  approved: "2026-12-13",
  checked: "2026-12-13T10:40:00Z",
  expires: "2026-12-16T05:00:00Z",
  source: "Action Network",
} as const;

type Target = [ReportedBaseline["metric"], number, number];
type Group = {
  player: string;
  slug: string;
  team: string;
  athlete: string;
  targets: Target[];
  match?: { event: string; game: string; slug: string; kickoff: string };
};
const groups: Group[] = [
  {
    player: "Christian Watson",
    slug: "christian-watson",
    team: "GB",
    athlete: "4248528",
    targets: [
      ["receivingTouchdowns", 10, 9],
      ["receivingYards", 1100, 1084],
      ["receptions", 75, 60],
    ],
    match: {
      event: "401873122",
      game: reportGames.GB,
      slug: "buf-gb-2026-2-14",
      kickoff: "2026-12-14T01:20:00Z",
    },
  },
  {
    player: "Isaiah Likely",
    slug: "isaiah-likely",
    team: "NYG",
    athlete: "4361050",
    targets: [
      ["receptions", 70, 64],
      ["receivingYards", 750, 697],
      ["receivingTouchdowns", 10, 8],
    ],
    match: {
      event: "401873121",
      game: reportGames.NYG,
      slug: "nyg-sea-2026-2-14",
      kickoff: "2026-12-13T21:25:00Z",
    },
  },
  // Thursday's official total already includes Week 14. Never add that game again.
  {
    player: "T.J. Hockenson",
    slug: "t-j-hockenson",
    team: "MIN",
    athlete: "4036133",
    targets: [
      ["receivingYards", 600, 572],
      ["receptions", 52, 55],
    ],
  },
];
export function reports(now: number) {
  const before = Date.parse(release.checked);
  if (
    !(now >= before && now < Date.parse(release.expires)) ||
    nflContractSeason(now) !== 2026
  )
    return [];
  return groups.flatMap(({ player, slug, team, athlete, targets, match }) =>
    targets.map(([metric, threshold, value]) => {
      const source =
        "https://www.nfl.com/players/" + slug + "/stats/logs/2026/";
      const baseline: ReportedBaseline | null = match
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
        id: [release.task, athlete, metric, threshold].join("-"),
        player,
        team,
        athlete,
        metric,
        threshold,
        value,
        baseline,
        source,
        throughWeek: match ? 13 : 14,
        publisher: release.source,
        url: sources[release.source],
        checked: before,
      };
    }),
  );
}
export type Report = ReturnType<typeof reports>[number];
