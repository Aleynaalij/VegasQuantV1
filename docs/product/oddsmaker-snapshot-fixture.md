# Oddsmaker: offline snapshot-input fixture

Scope: Elo Dec 27 handoff, #546 comment 8123006897. This is an independent
draft on current main, not a dependency on unmerged #569 and not an active
publisher. The research-only identity projection and fingerprint are extracted
from #569 at 730c53eda0bdf0f3f6d3ebac5b300e728360f7fb; a golden test compares
against digests produced with that original implementation. Official selections
are intentionally unsupported. No candidate identity fields have been changed.

Pass a synthetic candidate release, an explicit fixture clock and an inventory
of indexed source snapshots to `inspectSnapshotFixture`. It returns indexed
HOLD reasons and candidate/fingerprint hashes only; it cannot emit a release,
receipt, signature, authorization or publication. All slots are accounted for;
an empty release is explicitly invalid; zero matches are missing and multiple matches are ambiguous (even if identical). Each entry requires a separate synthetic expected binding for event, player name, subject ID, observation ID and fingerprint; a nonempty mismatch is held. The expected binding is fixture data, not an authenticated crosswalk or independent source.
Exact identity mismatches are rejected. Freshness is fixture-only: quote <= 15
minutes, availability <= 5 minutes, neither future, release and kickoff future.
Unknown or false confirmation holds. Even a complete fresh synthetic snapshot
holds for independent review, which this fixture cannot establish. These TTLs
are proposed test boundaries, not a production policy override.

No source capture, network, credentials, DB, provider budget, production gate or
publisher path is involved. The fixture cannot verify source independence or
actual player availability. Local tests exercise a network and writer trap,
missing/stale/ambiguous/unknown inputs, invalid empty releases, malformed and mismatched bindings, expiry edges, and original #569 identity digests for all four supported research market families.

Run: `node --import tsx --test tests/oddsmaker-snapshot-fixture.test.ts`.
