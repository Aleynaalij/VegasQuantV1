# VQ Burgundy: isolated implementation and control audit

Base: `7562eca5dc9834d06e5e6b3128dfce53a3653254`. The companion CSV inventories **74 route source entries at that commit**: 42 static consumer, 14 dynamic consumer, 10 admin, 5 restricted staging and 3 pre-existing design previews. This is a source inventory, not a deployment route manifest or 74 browser passes. Dynamic routes need known valid IDs and a separate missing-ID control.

## Clicked in Chrome: standalone prototype

All nine pages were reachable. Checked brand/Home and main navigation; each of the three prop cards; show all; adding and removing a fictional leg; saving and reopening after reload; Zone latest/saved filters, article and save/unsave; Home game board and Game Room; pregame/live/final and game tabs; recap; Follow/Unfollow, What's Changed, feature directory links, Records, Account and reset. These are local demo writes only. No actual pick, wager, or provider integration was tested there.

## Isolated changes in the real application source

- Home: keep a short sport selector and move the explicit research and game actions ahead of secondary tools. Lead with a recently retrieved observed live score, or an observed final when that slate has no live/upcoming game; otherwise preserve the player/research Headliner. No fictional score, real follow behavior, push notification or new data reader is added. Exact Home prop links carry player, game ID and stat for the existing builder; never auto-add. Recorded lines may fill the rail beside projections but have a separate dated section and never a current label.
- The Zone: research search and source first, with a compact tool group. Preserve current stories, publication routes, member activity and data behavior.
- Shared Game Hub: score and clock first, honest pregame and delayed states. Use existing summary data only. The NFL's existing live-matchup behavior remains the source of its latest play.
- Shell and visible surfaces: Burgundy tokens, calmer nav and focus treatment; Build a Lay and My Lays, with distinct Records/Account treatments; initial sport-desk, replay and props presentation touches. These touches are not full per-route redesigns.
- Off by default. `VQ_BURGUNDY_PREVIEW=1` must be set on a local development server only, and no Vercel environment may be set. New design fixtures also require `VQ_DESIGN_FIXTURES=1`. Do not add these flags to production or use production credentials when running the fixtures.

## Browser evidence from VQ source, not the standalone prototype

Against local development and synthetic/loopback configuration: Home rendered the same existing shared component, with a visibly labeled local fixture; clicked all three Headliner phases, board filters, team search, expand/collapse and Tools. Chrome verified that a projection card reached /parlays with the exact player, game and stat, while signed-out Save still required login. Game Room fixture passed Pregame, Live, Delayed and Final (including no premature score). Zone fixture passed search target/empty state, research-only toggle and original-publication navigation. The real /parlays route showed Build a Lay and the signed-out My Lays boundary. Account login entry rendered signed out; no credentials entered. Physical phones, unfolded scrolling and signed-in authorization were not tested.

## Product gaps found during the audit

1. The prototype's Records tab is visible to everyone. The real navigation currently gates its Records link. No change to that gate.
2. Prototype follows, fictional saves and research bookmarks are browser-local demos. Do not describe them as implemented real-account behavior. Define a user-scoped readback contract with the data owner before enabling a real "what changed" feed.
3. Home previously linked to Prop Finder by player name alone. The isolated treatment sends exact market/game filters to the existing destination; signed-in readback is still required.
4. Game fixture links can intentionally point at sport desks instead of real matchups. Label a desk link as a desk, and use known canonical real slugs for signed-in Game Room acceptance.
5. Replay links are hidden from the signed-out Tools group by the existing access rules. Verify their placement with a real permitted staging profile, not by removing the gate.

## Automated verification

The broader suite passed 1,075 tests before the final display freshness refinements. On the final source, TypeScript and the 22 targeted Burgundy, Home, Game Room, Zone and replay checks passed. Browser assertions above distinguish source UI, isolated fixtures and the standalone prototype.

## Remaining click audit

| Surface | Required acceptance before claiming parity |
| --- | --- |
| Sports desks and Game Rooms | Cycle sport chips; open matchup links and invalid-link controls; verify game, date, clock, latest verified action, delays and finals; compare pregame and empty slates per sport. |
| Dealer research and Zone | Find a publication, follow its original reference, chart and download; exercise stories, comments, reactions, bookmarks and follow controls against authorized isolated test accounts; confirm owner/nonowner boundaries and archive wording. |
| Player research and Lays | Check market filter on an eligible existing game, trace an expired line without auto-adding, add/remove each supported sport, save/reload, inspect saved and tailed layouts, and validate Gambly using a no-transfer test. |
| Records and shared picks | Compare graded/pending/void denominators, time filters, legal deep links and permission gates; check ID routing and empty sample. |
| Account, alerts and support | Use signed-in staging profiles for auth and entitlement gates, notification preferences and receipts, account navigation and feedback. Do not submit billing, deletion, password recovery or real outbound communications as part of a visual smoke. |
| Replay, Fear Index, Slots, Simulator and other tools | Render existing permissions, disabled conditions and informational copy; exercise playback/keyboard, deep links and reduce motion. Keep any gambling/funds flows out of the redesign audit. |
| Admin and staging | Inventory only during a consumer visual pass. Dedicated fixtures for publication changes, credential/account changes, billing and operations if separately scoped; never click those writes on production. |
| Accessibility and viewport | Keyboard, screen reader and focus treatment, touch sizing, no horizontal overflow; repeat across a normal phone, both states of the Duo, and desktop. Verify alt/accessibility labels, delayed data messaging and reduced motion. |

No production actions, credentials, migrations, publishing changes, access changes, provider calls or wager actions authorized by this pass.

## Second isolated pass

Five sport desks now have sport-specific field graphics and short paths to their existing destinations. NHL’s scorer shortcut is not duplicated. The Premier League desk does not advertise an unsupported soccer-only Zone filter. Support’s existing malfunction entry is first in its landing page. Signed-out Notifications now explains that the inbox requires sign-in rather than showing zero unread. Replay and Record surfaces have distinct typography and display framing; their access conditions are unchanged.

Chrome confirmed: NHL slate and scorer membership boundary, college slate anchor, five sport desk renders, Premier League fixture anchor, the signed-out notification message and the Support entry. The NBA Game Board shortcut reached its exact local route, but the disconnected backend displayed the existing unavailable state; it did not prove a populated board. Replay stayed at its access check in the disconnected browser. Signed-in data and provider feeds were intentionally not connected. Current review is not release acceptance.

## Protected-preview preparation (not a hosted result)

The branch disables automatic Vercel deployment. Local review still uses
`VQ_BURGUNDY_PREVIEW=1`. A deliberate hosted build can render the Burgundy
treatment only on the existing combined Atlas target, with its existing
staging-isolation contract valid, discovery on, `VQ_BURGUNDY_STAGE=1`, and
design fixtures off. The flag is not authorization. It is ignored on
production and on ordinary previews. The hosted presentation does not replace
the combined Home reader with the local Home3 fixture path; its existing
Home data path has priority. Local Game Room and Zone fixtures are unavailable
under the hosted switch.

Before a hosted run, verify actual deployment protection on the immutable
preview URL, compare the effective environment to the reviewed staging
inventory (names and scoped project only, no secrets in evidence), and
confirm a disposable authorized member and a denied control. Do not reuse a
timed entitlement or test fixture from an earlier workstream without checking
that it is still available and authorized. Compare an opt-in and flag-off build
from the same source with every other setting unchanged; verify sign-in,
route and action parity, then restore the original stage alias if changed.
A policy test for the flag-off state is not a hosted rollback rehearsal.
