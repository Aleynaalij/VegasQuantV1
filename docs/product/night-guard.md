# NBA three-point Dealer access preview

Review only. No deployment, account setup, grants or capture. The normal site remains a separate build and still contains its normal Supabase defaults and business APIs. Never deploy that site for this check. Git deployment is disabled for codex/night-guard and Next config rejects this branch on Vercel.

## Reproduce from a clean checkout

Use Node 22.13+ or 24 with npm ci. Run the following from the repository root.

```sh
node --require ./scripts/night/local.cjs --import tsx --test tests/night-guard.test.ts
node --require ./scripts/night/local.cjs --import tsx scripts/night/guard/build.ts
```

The second command prints a new temporary directory. Its .vercel/output contains a version 3 config and only the admin/operations function, metadata and three redacted AP-002 fixture summaries. No application bundle, live evidence, provider clients or secrets. Tests load this exact output shape over loopback with the existing synthetic auth service. They do not test Vercel routing or any hosted identity.

## Separate deployment decision

1. Elo reviews the commit and CI. Mike separately authorizes the exact prebuilt output only. Recheck ownership, alias history and Vercel Authentication on all preview URLs. The planned alias is vegas-quant-v1-git-codex-blackbox-phase4-goatq2s-projects.vercel.app under project vegas-quant-v1. Retain deployment dpl_AzguoTxNXzReLcDtENMMERbSQAMB for rollback. Stop on alias drift or concurrent branch deployment. Use a clean browser profile without previous service workers.
2. Require a preview-only environment with no inherited app, production, database, billing or provider credentials. Never reuse the old branch environment. Require VERCEL_ENV=preview, NIGHT_MODE=nba-fixtures, NIGHT_ORIGIN equal to the exact HTTPS alias without a trailing slash, NIGHT_SUPABASE_URL=https://apwndmcsjxzjxnpxfywo.supabase.co, NIGHT_PUBLISHABLE_KEY from vq-ap002-validation only, NIGHT_OWNER_ID for an existing synthetic validation administrator with verified TOTP, and a fresh secret NIGHT_COOKIE_KEY of 32 random bytes encoded as 64 lowercase hex digits. No credentials in Git, chat, browser JavaScript or build output. Verify key provenance and environment inventory externally. Runtime syntax checks alone cannot establish either. No new grants.
3. Confirm test-only project contents and re-review the installed operations_support list action, including admin AAL2 and active session checks. The underlying role has broader abilities. The preview exposes only a fixed server-side list call for authorization, discards the result except for ready state, and never returns a bearer. No general RPC, ticket inputs or live reader. Auth uses password, TOTP challenge/verify, user check and local-scope logout. The only allowed destination is the pinned validation project. Block other egress and verify no body, token or cookie logging.
4. Verify the prebuilt artifact, host routing and protection before inviting the operator. Only GET and same-origin form login/logout at /admin/operations are supported. Anonymous users may see only a login form behind Vercel protection. Check wrong password, invalid or absent MFA, a member and a non-designated admin cannot see fixtures. Verify the owner sees TEST DATA ONLY, no ticket data and no application links. Recheck after admin removal in disposable tests only. Sign out, expire the five-minute cookie and revoke a test session independently. Each old cookie must fail on a new read. Verify no business calls or writes. Never test a mutation against production.
5. On any isolation failure, unexpected access or side effect withdraw access and restore the recorded alias under rollback authorization. No sign-in instructions before the host is verified. Passing proves access only. The real source gaps in [coverage](night-coverage.md) and [fixture inventory](night-inventory.md) remain open. The one-slate rehearsal and seven-day trial each need separate approval.
