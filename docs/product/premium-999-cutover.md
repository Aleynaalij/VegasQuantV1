# New web Premium checkout: $9.99 monthly
Free registration and the existing 14-day trial are unchanged. This affects new
web purchases only. Existing $5 monthly subscriptions continue renewing against
their original orders; existing one-time passes retain their original end dates.
New season-pass sales stop when the new price goes active.

## Safe order to release
1. Check exact web SHA, schema diff and hosted CI. In a disposable database, verify
   the migration leaves the catalog on $5/month and $20 one-time when applicable,
   and that legacy renewals and pass entitlements are unchanged.
2. In an isolated Stripe test environment, run a fresh synthetic signup → email
   confirmation → required age gate → eligible checkout → webhook/entitlement →
   billing portal/cancellation, first before and then after activating the test
   catalog. Only use a verified isolated Stripe sandbox, disposable database and
   isolated app; never point a test webhook at a production data writer. The
   normal webhook route deliberately acknowledges signed test events without
   fulfillment. Sandbox acceptance must exercise the same subscription sync
   handler against the disposable database from a separately isolated runner;
   do not enable test-event fulfillment on production.
   Confirm Stripe's displayed amount and recurring interval match the
   app summary; check stale quote rejection and a legacy renewal by its original
   amount. Do not use production customers, credentials or live payment methods.
   Validate the exact draft reconciliation gate against real provider state,
   plus PG16 independent concurrency. Older linked/attempted/legacy unknown
   pending rows are never replaced on the timer alone. Only exact terminal
   expired, unpaid, no payment/subscription/intent/invoice/recovery evidence
   can release a prior order. Completed, unknown, absent or partial receipts
   fail closed. Recheck aggregate stale pending rows before cutover and do
   not clear historical unknown attempts without exact provider proof. Test
   that a late invoice wins the same user lock and blocks a second order,
   while a contradictory invoice after terminal reconciliation fails closed.
   Normal test webhook no-fulfillment must remain unchanged.
   Before payment, independently validate the exact sandbox portal's effective
   period-end cancellation, no proration and disabled plan updates; verify
   a hosted UI cancellation, actual provider event, same paid period and
   scheduled non-renewal. An API-only cancellation is not UI acceptance.
3. Before production deployment, read-only confirm the exact production portal
   is unambiguous and safe (see the Stripe acceptance runbook); preserve a staffed
   cancellation support route. Unsafe or ambiguous settings must be resolved
   separately before rollout, never auto-edited or used to launch a portal.
   Apply the reviewed additive migration to production only with exact approval.
   Verify the catalog still shows legacy offers and no old order was rewritten.
   Then merge and verify the web build serving production still quotes legacy
   amounts and can read the new catalog. The new guest UI deliberately hides
   retiring cards and says paid upgrade is unavailable until activation;
   the still-legacy server catalog is verified read-only. Verify paid checkout readiness.
4. Separately approve exact activation. As the authorized database operator,
   set premium_999_active=true where singleton and sales_paused=false, and
   verify one row changed. The new production quote must contain only monthly at
   999 cents, recurring. Old application versions cannot create a checkout
   after activation. No live test charge should be made.
5. Watch first real activation and renewal events for amount/entitlement mismatch
   and verify no duplicate purchase. Do not infer successful payment from
   readiness or test webhooks. Pending $5/season checkout sessions created before
   cutover may still be honored for their originally displayed price while valid;
   don't force upgrade, cancel or reprice them.
   
## Stop and recover
Set sales_paused=true on the singleton to stop new purchase creation across both
web versions. Leave the new schema and renewal compatibility in place so existing
$5 and $9.99 invoices are still accepted at their immutable original amounts.
Pause first if rolling back the web before re-verifying display and order paths.
Never drop the new order constraint or restore old $5-only invoice validation once
any $9.99 order exists. No change to access, login, identity, refunds or renewal
cancellation rules. Actual Stripe test-mode completion is an explicit gate, not
implied by tests against a synthetic database or by production readiness.
