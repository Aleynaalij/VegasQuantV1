# Burgundy public rollout candidate

Public presentation, existing member permissions. This is based on #373 and does not include the separate owner-preview changes in #374. The default is unchanged. The production-only release flag controls presentation for everyone, independent of signed-in state; it cannot enable access to premium props, saves, account data, publishing or billing. Design fixture routes reject Production explicitly.

The candidate clears Home's in-memory prior account data on account switches, discards stale reads, and clears premium Home rows when access is rechecked and no longer confirmed. Supabase, gateway rules, data feeds, payment setup, migrations, and schedules are not changed.

## Verification and approval

1. Review the exact commit and require its hosted checks. Prove flag-off and flag-on using isolated synthetic data before staging real accounts. Cover signed-out, free, premium and an in-place account switch, including denied account/private actions. Keep read-only hosted verification separate from synthetic saves.
2. Confirm normal phone, desktop and physical unfolded Duo. Verify real data and canonical links without changing production accounts, provider quota, publishing, billing or data. Existing QA limits in the audit remain open until proven.
3. Capture the currently serving deployment and keep it as rollback target. Review a production-shaped build before same-build promotion. Once approved, scope the opt-in to the single approved production candidate, not Atlas or other environments. Verify the exact promoted deployment, public Home/Zone, and preserved access boundaries. Do not assume editing the environment reverses a built static page; restore the previous immutable deployment and verify accounts and routes if rollback is needed.
4. Ask for production approval on the exact release candidate before the first production-connected deploy or configuration change. A green draft, protected Atlas preview or the earlier authorization to open #374 is not the public release decision.
