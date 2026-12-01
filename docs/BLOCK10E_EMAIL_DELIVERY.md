# Block 10E — transactional email infrastructure

Local validation: 1 December 2026, Australia/Sydney. Branch `feat/backend-10e`, baseline `43d2157`. No external provider, real email, deployment or subsequent block is enabled. Hosted CI for this branch has not been executed here.

## Architecture and transaction boundaries

`apps/api/src/notifications/` contains authenticated payload encryption, transactional enqueueing, a bounded worker, a separate worker Prisma client and an isolated memory adapter. Existing identity controllers, validation, authorization, shared throttling, password hashing, proof hashing and audit repositories remain in use. There is no second token system or public mailbox/worker endpoint.

Reset, verification/resend and pending email-change requests insert the hashed proof, encrypted outbox entry and security audit within the same Prisma transaction. A failure rolls back all three. Unknown-account acknowledgments remain generic. Superseded/consumed proofs are checked again before transport invocation. Email changes remain pending until proof consumption; password confirmation and session revocation are unchanged. No additional security-email types were invented.

The application currently has no enabled real transport. Requests return the account-neutral `503 DELIVERY_UNAVAILABLE` before public account lookup; no proof is issued. With explicitly injected test delivery and encryption, the acknowledgment says that a request was queued, not that mail was delivered. Environment configuration alone cannot enable the test transport, even with encryption keys present.

## Additive database change

`202611280001_outbox` creates `notification_outbox`: **38 application tables**, comprising the original 34, three Block 10D identity tables and one infrastructure table. Original schemas, two migrations and seed bytes remain unchanged. A separate Prisma schema file describes the outbox; SQL defines its restricted token/user references, lifecycle/payload/attempt constraints and indexes. A unique token reference prevents multiple messages for one proof. Resends issue a new proof and invalidate the earlier one.

The migration also adds `ef_lock_notification_identity(UUID)`, a narrowly scoped SECURITY DEFINER row-lock function with a fixed search path and PUBLIC execution revoked. It does not modify user fields. The worker receives execution only to serialize dispatch with existing proof-consumption transactions without UPDATE access to credentials.

Fresh CI bootstrap grants the API SELECT/INSERT on the outbox; it cannot update leases or delete history. `easyfinance_notification_worker` has outbox SELECT/UPDATE, proof reads and limited consumption-column updates, SELECT only on user id/email/status, audit INSERT and execution of the lock function. It cannot read passwords, sessions or financial transactions, create databases/roles, bypass RLS, delete history or migrate. Administration remains separate. Neither role is a production authorization boundary against a compromised database administrator.

The migration was applied only to an isolated PostgreSQL 18.7 cluster at `127.0.0.1:55432`, database `easyfinance_test_disposable_ci`. The developer database on port 5432 was not migrated, reset or seeded. Applying this migration there still requires explicit approval.

## Payload and link protection

Proofs retain their purpose-bound SHA-256 hashes. The outbox stores user/proof references rather than a plaintext recipient copy. Its recoverable `{email, token}` payload uses AES-256-GCM, a random 96-bit nonce and 128-bit authentication tag. Associated data binds message id, user, type, proof reference, expiry and key id. Each enqueue generates a fresh nonce. Random nonces provide probabilistic uniqueness; operators must bound message volume per key and rotate well before collision risk becomes material. This is not a claim of mathematically collision-free random values.

Server-only `OUTBOX_KEY_ID` selects a key from `OUTBOX_KEYS_JSON`, a mapping of short identifiers to 32-byte lowercase hexadecimal keys. Missing keys disable sensitive enqueueing. Invalid or partial configuration fails with a generic error, never the supplied value. Keys are not stored in PostgreSQL, source, logs or VITE variables. Tests generate ephemeral keys in process. Retain previous keys while unexpired messages need them; new messages use the current key. Lost keys cannot recover queued payloads: affected messages fail closed and users must request fresh links. Compromised keys require invalidating outstanding proofs, clearing queued payloads and rotating secrets. Database backups contain ciphertext and must be access-controlled; key backups require separate custody. Restoring an expired payload does not make it deliverable.

Terminal transitions erase ciphertext, nonce and tag. Decryption rejects expired records. Operator maintenance can clear expired payloads even with transport disabled, skipping active leases. Links use the configured exact application origin and a fragment token, not a query parameter or caller redirect. React removes the fragment immediately and keeps proof only in component memory; it is not persisted in browser storage. Fragments reduce server/referrer leakage but may briefly exist in browser history, extensions or screenshots before removal. No analytics or external resources were added. Existing no-referrer identity protection and no-store API responses remain; future hosting must enforce appropriate HTML cache/security headers too.

Templates provide escaped HTML and plain text, meaningful link text and no remote images. No production email-client rendering or inbox delivery is claimed.

## Worker lifecycle and adapter contract

Instantiate `deliveryWorker(workerDb, config, adapter)` and explicitly invoke `runOnce(batchSize)`, default 10, allowed 1–50. Nothing starts automatically in API/development mode. `stop()` stops additional claims and waits for the active bounded attempt; the host then disconnects the worker client. A production scheduler/process manager is intentionally absent while no provider is approved.

Claims use PostgreSQL `FOR UPDATE SKIP LOCKED`, a random ownership UUID, a 30-second lease and an atomic attempt increment. Processing locks the user and outbox, then rechecks ownership, lease, proof expiry/consumption, account state, recipient and token hash. Multiple independent workers cannot concurrently process the same live claim. Expired leases permit recovery after interruption. SQL and Prisma clients explicitly use UTC sessions; testing exposed timestamp decoding/queue eligibility inconsistencies with a non-UTC server default, so session timezone is now explicit without rewriting stored data.

Adapters accept `{idempotencyKey, signal, to, subject, text, html}` and must resolve `{accepted: true}` only after accepting responsibility. They must honor cancellation and classify permanent/temporary failures without sensitive errors. The worker imposes a five-second abort/timeout and a ten-second transaction bound. Missing acknowledgment is a temporary failure. Attempts use bounded exponential backoff plus 0–499 ms jitter, five attempts by default (schema maximum ten). Permanent or exhausted adapter failures terminate, erase the payload, invalidate the proof and write a safe `delivery_failed` audit. Crypto failures fail closed. Lease-exhaustion after an ambiguous crash does not revoke a potentially accepted proof; its normal expiry still applies.

States: `pending → processing → accepted`; temporary errors return to `pending`; permanent/exhausted failures become `failed`; expiry becomes `expired`; obsolete proof becomes `cancelled`. **Accepted means adapter acknowledgment, never recipient delivery.** There is no webhook, bounce or inbox status integration.

Processing is at-least-once with bounded attempts, not exactly-once delivery. A crash after external acceptance but before database commit may replay. Stable message UUIDs are provider idempotency keys. The memory adapter deduplicates only for its process lifetime; a future provider must provide durable deduplication and documented retention. An adapter ignoring abort can accept late, also requiring idempotency. Holding the user lock during the bounded call trades throughput for serialization with proof consumption; production load testing is pending. Database failures propagate and never manufacture acceptance.

## Operations and recovery

`deliveryMetrics(workerDb)` returns bounded state counts, attempt totals, temporary-failure counts, lease recoveries and oldest pending age. No recipients/tokens or public endpoint are exposed. Failure categories on rows are allowlisted; adapter exceptions/URLs are not logged. Existing HTTP audit/log allowlists remain.

`expireDeliveryPayloads(workerDb)` clears up to 1,000 expired eligible payloads, skipping active leases. `pruneDeliveryHistory(operatorDb)` deletes up to 1,000 terminal entries older than 30 days; neither runtime role has DELETE. These are explicit maintenance functions, not automatically scheduled jobs. Operators must schedule and monitor maintenance before enabling a real provider. No financial or identity proof records are deleted by them. Pending ciphertext can remain encrypted until maintenance runs; expiry checks prevent its use. Monitor pending age, terminal failures, retry rate, stale leases and database availability. No external monitoring, alert delivery or production runbook execution is claimed.

During outages stop dispatch, restore database access, reconcile ambiguous provider acceptances by idempotency key, then resume bounded batches. Do not reset terminal records blindly or revive expired proofs. Request new proofs after key loss or permanent failures. Review restore age and key availability before enabling processing on restored databases.

## Validation and preservation

| Executed suite          |     Result |
| ----------------------- | ---------: |
| Vitest                  | 247 passed |
| Live API/security       | 168 passed |
| PostgreSQL integrity    |  31 passed |
| Restored-copy integrity |  31 passed |
| Offline database        |  14 passed |
| Infrastructure          |   8 passed |
| Demo Playwright         |  50 passed |
| Real-API Playwright     |  16 passed |

Total: **565 passing cases** across these eight suites. Existing assertions were retained. New coverage includes authenticated encryption/tampering/key rotation, atomic rollback, missing keys, disabled delivery, independent claims, lease recovery, bounded retries, lost acknowledgment with stable idempotency, real timeout/abort, expired/consumed proof, maintenance, shutdown, restricted grants and unavailable database behavior. Existing identity tests exercise reset, verification, email change, replay, session revocation, enumeration resistance, CSRF, throttling and immutable account-scoped audit. Financial suites cover the unchanged ledger, imports, receipts, portfolios and tenant permissions.

Both production builds, production bundle checks, ESLint, Prettier, Prisma validate/generate/status, backend syntax, health/readiness/lifecycle, dependency tree and Git whitespace checks are tracked in local `.tmp/10e-*` evidence. Build checks reject React development markers and server-secret sentinels. Source/runtime identity tests also verify readiness failure behavior. No skipped tests were used to claim success.

A fresh seeded upgrade compared all 37 pre-existing table row hashes before/after the additive migration. A separate backup/restore rehearsal compared 38 application tables plus migration history, full row hashes, constraint definitions and triggers, decrypted the restored fictional outbox payload with its ephemeral key, then ran all 31 financial tests on the restored copy. Evidence is in ignored `.tmp/backup-rehearsal-8862e015bf98/`. Seven baseline database files and all **49 authoritative assets** match their preservation hashes.

Chromium workflows passed independently at **1440×900** and **390×844**. Reset, invalid/replayed link and account-security screenshots are under `test-results/block10e-layouts/`; the established design remains intact. Captures were inspected for readable controls, wrapping and delivery-disabled feedback. Browser tests check overflow, page errors, fragment removal and empty local/session storage. Other browser engines, real devices and real email clients remain untested. Browser runs retain a non-fatal pg driver warning about concurrent client.query calls in the existing Prisma adapter stack; compatibility with a future pg major remains to be reviewed.

The three CI jobs (`quality`, `demo-browser`, `database-api`) remain intact. Existing discovery automatically includes new Vitest/API tests. Bootstrap provisions the restricted worker role and masks its generated connection; no third-party secrets are required. Preservation checks include the two Block 10D schema/migration files; backup table expectations include the approved outbox. Hosted CI has not been run for this branch. Local backup/upgrade rehearsals are separate from the hosted workflow.

The final audit discovered the new [cross-spawn Windows command-injection advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). Its compatible 7.0.6 → 7.1.2 transitive update is confined to the lockfile; no Prisma major change or new dependency override is introduced. The post-update audit reports zero known vulnerabilities.

## Review and production prerequisites

Local implementation and validation are complete and ready for review. No deployment/provider integration is authorized. Production still needs approved delivery provider and durable idempotency, secret/key custody and rotation, scheduling and maintenance, monitoring/alerts, delivery/bounce handling, capacity tests, hosting cache/header policy, deployment database configuration/authorization review and backup policy. The current guarded database configuration remains development/test-only. No claim of production readiness or real external delivery is made.
