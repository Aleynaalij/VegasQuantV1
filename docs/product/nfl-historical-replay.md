# NFL Historical Replay review

## Claude and Elo handoff

The proposed `vq-nfl-replay/1` response uses a discriminated status, a stable game ID,
home/away teams and score, and ordered events with stable IDs. State uses the
Simulator's period, seconds remaining, possession and home/away score conventions.
Event order follows the source, including ties. Null means unknown. Historical
playback has no simulation runs, model outputs or player projections.

For isolated review only, set `NFL_HISTORICAL_REPLAY_REVIEW=1` and use the existing
server-side admin session from Game Hub with
`GET /api/nfl/historical-replay?game_id=fixture-historical-replay&fixture=1`.
Display “Synthetic fixture” wherever this response is rendered. Ordinary IDs,
including `2024_22_KC_PHI`, return the typed unavailable state. Route is disabled
by default and on Vercel production; anonymous and non-admin requests are denied.
The existing Simulator route and access controls have no diff. Claude's UI can
consume this response when ready. The fixture is a short sequence for UI checks.

## Completed source candidate

Super Bowl LIX, February 9, 2025. NFL GSIS gamebook URL
https://www.nflgsis.com/2024/POST/04/59841/Gamebook.pdf .
nflverse game ID `2024_22_KC_PHI`, source legacy ID `2025020900`.

Existing nflverse PBP source, 2024 release:
https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_2024.csv.gz .
Retrieved December 4, 2026, around 06:32 ET. Exact compressed digest is pinned in
`research/game_sim/historical_replay.py`. The nflverse-data repository publishes
CC BY 4.0 terms, requiring attribution, a license link and indication of changes.
The normalized candidate uses factual structured fields only. Its source license
does not supply separate rights to NFL gamebook prose, logos, video or tracking.
The gamebook is an independent comparison reference. Product review should
record approval of the precise member display fields before activation.

Run `python3 research/game_sim/historical_replay.py /path/to/play_by_play_2024.csv.gz`.
The extractor checks source bytes, 176 rows in unique source order, the end marker
and the 40–22 score against the gamebook. It omits source descriptions from output.
Clock after a play and resulting possession are unknown unless explicitly known.
The official summary logs scoring at the end of the play while the source logs
the snap/start clock. For example, the source marks the final KC touchdown at
1:56 while the gamebook scoring summary records 1:48. This is a semantic difference
to check against the official play-by-play. Full order, clock and possession
reconciliation is open. The extractor output is internal source review,
Eight adjacent ID inversions at tied clocks place timeout rows before lower-ID plays. The extractor preserves file order for review and does not silently sort those rows.
never served by the route.

## Independent acceptance

Verify exact SHA and run `node --import tsx --test tests/nfl-historical-replay.test.ts tests/game-sim-contract.test.ts`
and `npx tsc --noEmit`. Exercise disabled, anonymous, member, and admin access on
the isolated target with known sessions. Open the fixture from Claude's Game Hub
flow, then confirm a real game gives unavailable and never silently falls back.
Record mobile and fixture results separately from official-record reconciliation.
No merge, deployment, migration, access grant, or new provider spend is needed.
