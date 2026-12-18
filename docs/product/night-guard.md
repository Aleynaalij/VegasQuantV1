# NBA three-point Dealer access lab

Elo reviews the exact commit before any hosted release. This is a synthetic access test. No live observation, scheduler, publishing, ticket access, notifications or trial. Keep the old AP-002 environment and its alias untouched.

## Review and reproduce

From a clean checkout on Node 22.13+ or 24, run npm ci followed by

```sh
node --require ./scripts/night/local.cjs --import tsx --test tests/night-guard.test.ts tests/night-lab.test.ts
node --require ./scripts/night/local.cjs --import tsx scripts/night/guard/build.ts
```

Inspect the temporary directory printed by the second command. Only .vercel/output is eligible for review. It contains the version 3 config, one /admin/operations function, its metadata and three fixed AP-002 fixture summaries. No SQL, enrollment script, credentials or application routes belong in the artifact. Local tests use disposable PostgreSQL and loopback auth. They cannot certify hosted access.

## Isolated setup

1. Confirm Supabase project vq-nba-guard-lab in ProjectLand, reference kzmbmrcgibbjttvdlrjb. Disable public signups and anonymous sign-ins before creating any accounts. No imports, external providers, real email, business tables or production roles. Stop on unexpected identities or data.
2. The credential custodian uses the private Supabase Auth dashboard to create exactly owner@nba-guard.invalid, member@nba-guard.invalid and reviewer@nba-guard.invalid with email auto-confirmed and distinct random passwords held in a password manager. Never send invites. Record the three IDs privately and reconcile against the creation inventory. The reviewer is a synthetic non-designated administrator for denial testing. No account gets platform privileges.
3. From an unrecorded private terminal, run node scripts/night/guard/enroll.mjs owner, then repeat for member and reviewer. Use the lab publishable key and the corresponding lab password. The tool displays the enrollment key only in the private terminal. Never copy it into chat, logs or Git. It checks TOTP and signs out locally. Stop on incomplete enrollment.
4. [access.sql](../../scripts/night/guard/access.sql) is a lab-only review artifact outside application migrations. Require separate authorization before installation or new privileges. It snapshots the exact roster, grants authenticated callers only the narrow Boolean access check and no table access. Verify the owner UUID, active session, AAL2, verified TOTP, expiry, and denial on inventory drift. Verify no other exposed functions or writable objects. Do not copy the old Operations API.
5. Vercel target vq-nba-guard-lab, project prj_BkGc3L0vsqRlbwupPEdqwIyS7LCf, intended host vq-nba-guard-lab.vercel.app. Verify alias ownership and availability before use. Require Vercel Authentication on all URLs, no Git integration, no inherited application credentials and system variables VERCEL_ENV=preview and VERCEL_PROJECT_ID matching this project. No production promotion. Require exactly six preview-only application settings. NIGHT_MODE=nba-fixtures, NIGHT_ORIGIN=https://vq-nba-guard-lab.vercel.app, NIGHT_SUPABASE_URL=https://kzmbmrcgibbjttvdlrjb.supabase.co and NIGHT_PUBLISHABLE_KEY from this project only. Set NIGHT_OWNER_ID to the designated synthetic owner UUID and NIGHT_COOKIE_KEY to 32 fresh random bytes encoded as 64 lowercase hex digits, privately as sensitive values. No payment integrations, bypass links, secret logging or provider egress.
6. After review and separate authorization, verify the prebuilt digest and protection at all URLs. Confirm anonymous, invalid MFA, ordinary member and reviewer sessions never see fixtures. An owner must see TEST DATA ONLY. Recheck access after five minutes, logout and independent revocation. Verify the old cookie fails, no ticket or business writes occur and no other routes are exposed. Stop on any discrepancy. Withhold the operator link until acceptance. A pass does not authorize a rehearsal or trial.
