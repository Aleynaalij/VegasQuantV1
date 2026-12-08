# Burgundy owner-only preview candidate

This follow-up to draft #373 does not put Burgundy on for members and does not opt anyone into Home 2.0. It adds a separate, normally off, presentation switch. It must not be deployed, merged, or configured on Production without approval of the exact candidate.

The isolated local/Atlas switches are unchanged. The owner preview is dark unless a separate production-only flag and exactly one approved account are configured. Its own same-origin server endpoint confirms the selected account with existing Auth/MFA verification and checks that the verified session still exists and is unexpired through the existing server-only session check. It sends back only a private, non-cacheable yes/no. It does not grant data access, change an account, alter entitlements, or enable any providers, publication or payment behavior.

The app begins with the ordinary experience. A positive server answer selects Burgundy styling and the preview Home/Zone presentation. No remembered client flag selects an audience. The app clears eligibility on account changes and logout; access is rechecked on focus and at least every 30 seconds while visible. The visual grant is bounded to 40 seconds or the token expiry, whichever is sooner. This lease is not a data permission; active pages retain the existing authorization checks. On an account change, a late answer for the old token cannot enable the preview.

## Before an approved production preview

- Confirm a specific real Vegas Quant owner account, usual MFA sign-in and the existing server-side live-session function. No account or database changes are part of activation.
- Require exact-commit checks and independent review; confirm current non-owner and signed-out presentation does not change. Prove the flag-off state and record the prior serving deployment.
- Obtain separate approval for the exact candidate, the single owner and preview scope. Preview walkthrough is read-only: no saves, comments, follows, provider calls, billing, publishing or account operations. Synthetic save and reload were already tested with an isolated database.
- Check real navigation, original source and timestamps, member data visibility, mobile and physical unfolded Duo. Rehearse switching the owner preview off. No member release is included.
