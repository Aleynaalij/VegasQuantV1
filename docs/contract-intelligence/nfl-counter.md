# NFL incentive counter review

**December 13 owner policy.** [Owner-directed assignments](../agents/owner-assignments.md) governs delegated tasks and the separate NFL reported tier. Existing registry requirements below apply to verified entries.

This slice consumes the existing member-visible, active, verified registry. It has no writer, publication path, schedule or new network request to a sports provider. A draft term stays hidden. The source of a contract and the source of an official stat must be reviewed separately.

## Week 14 desk

Games previews three distinct players. Expand for all targets or switch to season milestones. The green bar shows progress toward the threshold, capped at 100%. It measures neither probability nor payout. Open a row for context and sources.

Of 37 rows, 32 use Week 13 totals with a possible Game Room update across ten exact matchups. Minnesota includes the Thursday final. Three sack totals remain dated Week 13 snapshots without confirmed live identities. Omit career totals, unclear terms and duplicate reports. The dated batch expires at midnight ET entering December 16.

## Evidence

Start with the [season ledger](https://www.spotrac.com/nfl/contracts/incentives/_/year/2026), [matchup list](https://www.spotrac.com/nfl/contracts/incentives/matchups) and [Action Network](https://www.actionnetwork.com/nfl/2026-nfl-contract-incentives-milestones-tracker-player-props-odds) for private discovery only. Do not scrape or import these tables. Trace each candidate back to a primary clause or independently sourced original reporting in accordance with the registry rules. Syndication, duplicate rows and a team announcement with no terms do not provide independent confirmation. Resolve amendments, payout type, total versus incremental tier, regular season definition, and every AND/OR condition before publication. Never sum tiers automatically.

## Review contract

The executable example in tests/nfl-counter.test.ts supplies the latest append-only manual_admin progress row. Its computed object uses nfl-counter-v1. The reviewer binds the contract, league player ID, ESPN athlete, team, season, metric, tier, threshold and amount to the specific games UUID, slug, ESPN event, kickoff and week. Keep the full qualifier expression in qualifier. Set amount to null when undisclosed. The baseline source links to the player's official NFL regular-season log, with baselineAt before kickoff and throughWeek one less than the event week. Confirm completeness, including byes, trades and reschedules. stat_value is the pregame season count until reconciliation. Never substitute a partial current week. A newer unrecognized snapshot supersedes the prior row and disables the overlay. Coordinate future nightly writes before activation.

Injury and inactive labels require dated NFL evidence. Inactive blocks provisional credit. Injury does not undo prior stats. For postgame reconciliation use the [NFL gamebook](https://support.nfl.com/hc/en-us/articles/35869678028180-Game-Books) and a new snapshot with final.gamebook, final.baseline and final.credit. stat_value must then equal the corrected season total. Subsequent corrections require another reviewed row. No result certifies payment.

## Replay and limits

Run `node --import tsx --test tests/nfl-counter.test.ts tests/nfl-incentives.test.ts tests/live-game.test.ts tests/game-hub.test.ts`.

The CAR–TB recording preserves halftime receiving and defense columns. The test supplies missing identifiers, an invented threshold and synthetic before/after snapshots. A repeated cumulative four receptions stays four. A correction back to three reverses the crossing. A nullified play changes the count only once the box is corrected. Play descriptions never assign credit. A missing player row, DNP, ambiguous key, missing HTTP Date or incomplete identity supplies no new credit.

The Game Room reuses the existing summary poll. ESPN HTTP Date timestamps the response, not an individual play. A failed poll or 90 seconds without a fresh response marks the last reading delayed. Research shows league-wide baselines, links to each room and delayed box totals from rooms visited in the same client session. There is no continuous background league feed. Reloading loses provisional memory. Preserve member access checks on every refresh.

Before live release verify reuse rights and a real event's identifiers, timestamps and box definitions against a gamebook, including whether totalTackles matches a given combined clause. Confirm the signed-in desk and room with a reviewed row. Do not advertise per-play coverage or activate a collector from this proof.

## Week 15 desk • December 19, 2026

Mike assigned Codex the current NFL Desk refresh. The release commit for this section binds the dated server batch. Week 14 remains available to historical tests only. Week 15 ends at midnight Eastern entering December 23. Verify the release checks before shipping.

Ten reported counting-stat targets across nine matchups. Contract reference [Action Network, dated Dec 15](https://www.actionnetwork.com/nfl/2026-nfl-contract-incentives-milestones-tracker-player-props-odds). Progress uses individual NFL regular-season logs through Week 14. Dallas had a bye. Flournoy also requires a playoff berth. [Tennessee's game log](https://www.tennesseetitans.com/team/players-roster/jacob-martin/logs/) confirms zero additional sacks for Jacob Martin at Detroit. His 9.5 is a dated snapshot only. The other eight athletes match roster IDs and the specific Week 15 event, game and kickoff. Likely starts at nine receiving touchdowns with no Week 14 overlay. No payout claims, unverified snap shares, kicker statistics, registry writes, alerts or recurring jobs.

## Week 16 NFL Desk • December 23, 2026

Mike assigned Codex the reported contract refresh. The protected merge commit records the release. The pre-existing 30 season milestones retain their own opening time. Contract terms were checked at 12:02:30 UTC on December 23 against the [Action Network Week 16 tracker](https://www.actionnetwork.com/nfl/2026-nfl-contract-incentives-milestones-tracker-player-props-odds), updated December 22. Both lists expire December 30 at 7 a.m. Eastern. All 16 [NFL matchups](https://www.nfl.com/schedules/2026/REG16/) were compared with stored game and event IDs, teams, slugs and kickoffs.

Regular-season totals use the individual NFL log links on the cards. Week 15 gamebooks cover [Wilson](https://static.www.nfl.com/image/upload/v1797728427/gamecenter/ac414151-4feb-11f1-abca-2c54536568a9.pdf), [Likely](https://static.www.nfl.com/image/upload/v1797800871/gamecenter/ac6051b9-4feb-11f1-abca-2c54536568a9.pdf), [Watson](https://static.www.nfl.com/image/upload/v1797800031/gamecenter/ac604a6e-4feb-11f1-abca-2c54536568a9.pdf), [Olave](https://static.www.nfl.com/image/upload/v1797841524/gamecenter/ac60584b-4feb-11f1-abca-2c54536568a9.pdf), [Martin](https://static.www.nfl.com/image/upload/v1797801471/gamecenter/ac605b63-4feb-11f1-abca-2c54536568a9.pdf), [Allgeier](https://static.www.nfl.com/image/upload/v1797812274/gamecenter/ac60617b-4feb-11f1-abca-2c54536568a9.pdf), [Flournoy](https://static.www.nfl.com/image/upload/v1797841524/gamecenter/ac7f5336-4feb-11f1-abca-2c54536568a9.pdf), [Hockenson](https://static.www.nfl.com/image/upload/v1797826919/gamecenter/ac7f6703-4feb-11f1-abca-2c54536568a9.pdf), [Henry](https://static.www.nfl.com/image/upload/v1797914128/gamecenter/ac7f6aff-4feb-11f1-abca-2c54536568a9.pdf).

The 15 open thresholds include 14 live baselines and a dated Martin snapshot (NFL slug jake-martin, no verified live binding). Freeze five Week 15 crossings. Collapse repeated Hockenson tiers. Exclude combined touchdown and playing-time measures. Keep Dallas playoff eligibility separate from its stat thresholds, and distinguish Arizona's playoff uplift from its base yardage tier. No payout determination.
