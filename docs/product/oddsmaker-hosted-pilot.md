# Hosted one-shot shadow pilot: private process integration, not deployment approval

This draft extends #578's frozen broker with authenticated encrypted RPC, a separate
signed durable witness head, and Node process entry wrappers. It does not provision
anything, activate an Odds API credential, change production, or publish. The
manual GitHub workflow remains default disabled. Tests use generated fixture keys,
loopback HTTP only, mock provider bytes and a mock observer of a committed fixture
marker; the existing native PG17 suite independently demonstrates database writer
and reservation semantics. This is not a real-host security certification.

## Trust boundary

- Render Hobby ($0 workspace fee) supports private networking within one owner
  workspace, but its sole administrator controls all services and vaults. Two
  processes there are **shared-owner trust**, not independent administration.
  Render Pro is $25/month before compute and exceeds the approved $25 ceiling.
- Candidate design: Mike-owned Render broker ($7/mo + 1 GB disk $0.25/mo),
  new isolated PG17 Basic ($6/mo + 1 GB $0.30/mo), **$13.55/month base**.
  The loader and independent witness would need a distinct existing trusted
  environment with persistent private storage, independent signing key, and
  authenticated connectivity. No such Elo-administered account or vault has
  been verified. The Dot environment is read-only, ephemeral and not a public
  network service. The remaining cost therefore remains unverified: do not buy.
  No existing VQ production/Atlas/AP002/consumer/NBA lab is approved for reuse.
- For a one-shot pilot only, separate synthetic software keys/processes may be
  tested under shared owner administration, but this is not equivalent to
  independently controlled live custody. Never claim the provider capture or
  independent market validation is proved by it.
- Render private services are not externally reachable; cross-workspace /
  external connectivity needs reviewed authenticated HTTPS or private tunnel.
  The transport supports an exact fixed HTTPS URL with encrypted/authenticated
  packets, domain-separated by run/route/direction/request. A public HTTPS
  ingress, if chosen, is externally reachable but rejects unauthenticated
  ciphertext; this is not a private network. No actual tunnel or endpoint is
  configured. Do not expose an unprotected broker.
- Broker holds provider secret and encrypted original receipt disk separately.
  Loader receives no provider key. External witness independently checks
  signed envelopes, exact scope, restricted observer and committed reservation,
  commits its own unique pilot/stage/approval/claim head, signs a fresh nonce
  receipt. Broker checks signature, exact head chain and persists receipt before
  resolving the source key. Simulated broker rollback is refused by independent
  witness ledger. This does **not** prove both stores can't be rolled back by
  a shared administrator; independently trusted external head must be retained
  outside broker control. Do not restore a previous witness state or rerun.
- Owner and custodian Ed25519 public pins must be enrolled independently;
  prove distinct ownership with synthetic challenges and verify public
  fingerprints out-of-band. Mike's tested iPhone signer does not enroll the real
  key automatically. No actual Elo custody identity is established. A separate
  human is not inherently mandated; an independently controlled durable
  software/key service can fulfill the function if verified. The source rights
  and custodian approval must be proven before credential injection.

## Exact entry configuration (still requires independently reviewed operator setup)

Deploy code/artifact pinned to a separately reviewed exact source commit and
runtime bundle, no automatic deploy, no production env inheritance. The
`scripts/oddsmaker/run-protected-host.ts` process refuses startup absent the
explicit exact-owner-approved-one-pilot flag, role, private config and reviewed
code/bundle pins. Artifact byte hash is checked, but the loaded dependency tree
and actual host image must still be independently reviewed and pinned. Never
use a raw provider key in environment variables, CI, chat, or the loader.

- Broker role: private config directory, owner/custodian public PEMs, broker
  channel key, witness channel key, encryption key, dedicated observer DSN file,
  durable broker ledger mounted separately, fixed reviewed witness HTTPS
  endpoint, and provider-key file only in this service. No default key.
- Witness role: independent private config directory, same public pins,
  separate custodian private key, witness channel key, dedicated observer DSN
  file, durable witness ledger outside broker admin recovery control. No
  provider key, publisher role, or broker storage.
- Loader role: separate public pins, broker channel key, dedicated operator and
  observer DSN files, exact broker HTTPS endpoint, signed baseline packet and
  handoff path for separately approved recheck packet. No provider, witness
  private key, DB admin, or publication credential.
- All roles verify TLS PG17 connection, database name `oddsmaker_fixture`,
  configured isolated host, dedicated direct login and existing role-denial
  preflight before use. The separate administrator must install the exact
  reviewed disposable fixture schema, seed marker and SHADOW policy, and
  register signed baseline/recheck approvals in the isolated SQL tables. Actual
  private control-plane admission/atomic signed packet delivery is not yet
  installed; do not improvise with pasted secrets or public artifacts.
- Broker/Witness fixed private RPC only. Keys are exactly 32 private bytes, not
  printed or transmitted in payload. The channel transport uses HTTPS with
  server certificate validation in PROTECTED mode and authenticated encryption;
  test-only loopback HTTP is explicitly not a valid real ingress.
- Owner uses the reviewed mobile signer to sign the first exact stage, then
  separate new recheck approval only after independently verified original
  receipt and registered stage link. No data source calls today. Maximum one
  event/market, two stages, two credits total, no retry and no publisher permit.

## Phone steps (after actual host and identities verified, never before)
1. Mike signs in directly to his approved Render account on the iPhone; no
   account creation or paid selection until independently verified isolation
   and exact cap approval. Inspect protected service and code pins.
2. When separately approved, enter the provider key only in the **broker's
   private secret file** via service Environment > Secret Files. No shared
   environment group, no loader variable, no GitHub secret. Verify service
   isolation first. Do not enter credentials into this chat.
3. Enroll owner public signing key through the verified private handoff; the
   independently administered witness public key must already be pinned and
   verified. The private signer keys never leave their controlled environments.
4. Review exact event/quote/source/expiry and sign baseline. The independently
   verified original receipt is retained privately. Recheck requires another
   exact approval. Stop on mismatch, expired approval, inaccessible host or
   unverified role; no duplicate/retry. No actual live pilot authorization yet.

Official sources: https://render.com/pricing, https://render.com/docs/private-network,
https://render.com/docs/team-members, https://render.com/docs/disks,
https://render.com/docs/configure-environment-variables. No subscription,
provisioning, live capture, deployment, or source credit was approved by this
draft.
