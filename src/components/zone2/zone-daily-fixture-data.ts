import type { BetOfDay, ThisOrThat, Trivia } from "./zone-daily";

/** Fictional teams, players, prices and votes, for local layout review only. */
const LATER = new Date(Date.now() + (2 * 60 + 15) * 60000).toISOString();
export const ZONE_DAILY_FIXTURE: { pick: BetOfDay; trivia: Trivia; poll: ThisOrThat } = {
  pick: {
    matchup: "HAR Hawks @ SUM Peaks",
    market: "Spread",
    side: "HAR",
    line: "-4.5",
    price: -110,
    book: "Sample Book",
    observedAt: new Date().toISOString(),
    reasoning: "Fictional: Harbor ranks first in transition efficiency while Summit plays the second night of a back-to-back.",
    researchHref: "/design-preview/zone-live#research",
    verified: true,
    caveat: null,
  },
  trivia: {
    id: "fixture-trivia",
    prompt: "Fictional: which sample QB holds the single-season passing TD record?",
    choices: ["Sample Arden", "Sample Brook", "Sample Calder", "Sample Dane"],
    closesAt: LATER,
  },
  poll: {
    id: "fixture-poll",
    prompt: "Who scores more tonight?",
    sport: "nba",
    options: [
      { id: "a", name: "Jordan Tate", detail: "BOS" },
      { id: "b", name: "Jalen Booth", detail: "MIA" },
    ],
    closesAt: LATER,
    status: "open",
    mine: "a",
    counts: { a: 8259, b: 5981 },
  },
};
