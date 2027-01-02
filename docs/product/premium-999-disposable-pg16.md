# Disposable PG16 billing catalog test (no Stripe)
Run only against the fresh local service database named `vq_billing_fixture`, version
16, with synthetic users, policy, orders and invoices; the test rejects any other
database and rolls back. No production dump/schema/records, keys or provider calls.

The fixture applies the original checked-in membership/payment and subscription
migrations verbatim, the original 14-day trial migration, the original account-erasure
job table and billing insert guard slice (not the unrelated account-deletion tables),
and then the exact Premium catalog migration. Minimal auth/public research-table
prerequisites exist only to let the older migration parse; this does not claim full
production-schema compatibility. Compare live catalog/grants/schema separately,
read-only, before asking for any production migration approval.

Acceptance:
- Off on install; legacy $5/month and $20 season through actual cutoff; historical
  $7/$10/$20 paid orders and memberships unchanged byte-for-byte.
- Service-only RPCs, private policy and helpers denied to service direct access,
  anon/auth callers denied; no accidental privilege escalation.
- Exact quoted cents, pending retry idempotency, stale/retired/invalid amount and
  unconfirmed/active/deletion-in-progress denials; legacy route fails closed when
  $9.99 is active. Old unexpired pending sessions remain honorably fulfillable.
- Existing $5 renewals and $9.99 renewals bind the original immutable amount;
  wrong-amount invoice rejected, duplicate invoice/event preserves entitlement,
  cancellation retains paid-through date, refund/block persists on later webhook.
- Sales pause blocks new legacy and new checkouts without stopping existing
  renewal; rollback leaves zero durable fixture changes.
- Trial boundary uses the transaction-stable UTC PostgreSQL clock: one millisecond before expiration allows access; exact expiration and one millisecond after deny access. The actual membership status and existing market RLS policy are exercised with synthetic claims; anonymous/guest access and direct helper execution are denied. Zero trial billing orders are asserted throughout.
- The trial fixture supplies a synthetic `auth.users` row and a JWT-claim shim. It does **not** exercise GoTrue signup, email confirmation delivery, real session or age-provider verification. D4 separately proves app checkout denies already-entitled viewers before billing mutations.

Independent hosted CI can run against a `postgres:16` GitHub Actions service using
only local, hardcoded disposable credentials. Full Stripe test-mode acceptance remains
a separate gate: verified test account/keys and signed webhook secret in secure
runtime storage, proven disposable DB/app/identity environment, test-mode checkout,
sandbox webhook verification and isolated invocation of the same fulfillment handler
(normal app webhook **deliberately does not fulfill synthetic Stripe test events**),
portal cancellation and entitlement tests. No credentials or production writer in CI.
No production deploy or billing activation follows from this fixture passing.
