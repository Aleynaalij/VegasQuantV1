# Mixed-sport Build a Lay release review

## Candidate scope

- The release candidate builds on the shipped Home and college Market Watch split (PR #350). It changes only the builder, saved-lay read/write protection and related tests. It does not turn on a new odds feed, publishing schedule, billing path or Gambly automatic transfer.
- Confirm the live NBA Save baseline is present before applying the migration. The migration does not rewrite historical saved slips or stored quote rows.
- An active Supabase session and the existing age checks are required to read or delete saved slips. An active membership is still additionally required to save. An eligible signed-in former member can still read their own saved history. Missing, foreign, expired, revoked and malformed session claims deny access, even if an access token has a valid signature. Same-user device sessions are checked independently.
- Gambly copies recorded selections only and requires the user's separate 21+ confirmation. It does not claim to live-verify a move, transmit the slip automatically, or place a wager.
- The PR branch intentionally does not trigger Vercel deployment. Its previous generic preview used the production database. Do not use it for verification, and do not repoint shared preview settings. This branch rule does not change automatic deployment from main.

## Release sequence for a separately approved production change

1. Pin the candidate SHA. Confirm CI, independently review the short-lived session/ownership policy, and ensure the target migration status and rollback owner are verified. No application merge or database action before explicit exact-candidate approval.
2. Apply the reviewed database change before exposing the mixed-sport builder. Verify NBA-only clients still save and can read their own existing slips with a current eligible session. Ensure no anonymous access or direct inserts; check an expired session reads no rows and cannot save.
3. Merge the approved candidate and verify the resulting main SHA's production deployment. Confirm a signed-in member's mixed-sport Save and reload using only supported fresh lines; verify no publishing or billing changes. NHL points/goals appear only for supported fresh paired quotes. Shots on goal is separately gated on collection/coverage and does not block NBA/NFL or supported NHL markets.
4. To roll back writes, run the candidate’s reviewed NBA-only fallback in `supabase/rollback/20261204141000_multisport_member_prop_lays_writer.sql`. It retains active-session and age checks on writes, and does not remove the read/delete guard or delete saved rows. Keep cross-sport history rendering available until checked: the pre-split builder was NBA-only and is not evidence that it correctly labels historical mixed slips. Reapplying the candidate Save writer restores the same saved slip identity without duplication. Full UI rollback needs an explicit check of saved-history presentation. Do not drop saved rows or weaken gates.

## Evidence boundaries

The earlier temporary validation session completed a genuine MFA sign-in and mixed-sport Save/history/Gambly clipboard walk. The permanent candidate introduces a database-level session check independent of whether age enforcement is enabled. The fixture SQL suite exercises legacy NBA Save, the previous age helper, ownership, current-session and revoked read/write/delete controls, mixed-source prices, stale/moved lines and writer rollback; automated browser smoke uses isolated fixtures unless explicitly reported otherwise.
