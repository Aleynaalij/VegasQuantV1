# Home → Build My Cheat Sheet (NBA)

Separate consumer entry, not the Dealer publication or Blackbox. NBA Home CTA keeps the major-news banner and Headliner unchanged. The page opens on full-game recent form; period is visible without opening Customize. Filters cover games, sportsbooks, markets and side where the returned slate supports them. Use only the stored slate and exact quote observations. Full game supports points, rebounds, assists and made threes. First-quarter points/rebounds/assists use stored first-quarter appearances and a descriptive reference threshold. No 1Q sportsbook quote or 1Q made-three coverage is assumed.

Member and age verification run before reading or returning research, including PNG requests. No account, publishing, billing or provider writes. The page labels the 24-player research cap and offers 18 rows per page. Missing or conflicting stats are not zeros; pushes are separate from losses. The existing quote freshness rule withholds stale prices in the app and PNG. If the displayed rows changed before export, reject the export instead of substituting different odds. PNG is a manual download with the VQ name, slate, filters, market, side, timestamp, hit denominators and no personal data.

## Review gates

- Run focused scoring/PNG tests and TypeScript against the exact branch.
- In an isolated app test: Home CTA → member builder → change period/filter/page → matching PNG; check narrow phone and desktop.
- Check signed-out/expired and non-entitled access for both formats. Do not run member tests on production without separate agreement.
- Verify observed coverage by sport, period and book before expanding.
- No merge or deployment until reviewed and authorized.
