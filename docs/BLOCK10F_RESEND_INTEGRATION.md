# Block 10F — Resend integration and portable delivery

Implemented on `feat/backend-10f` from baseline `a5f580b`. Local validation finalized 6 December 2026 (Australia/Sydney). No real provider requests, emails, DNS changes, deployment, subscription changes or subsequent block were authorized or performed. The user reports the previous baseline passed CI #13; this branch's hosted CI has not been executed here.

## Provider boundary and implementation

The existing encrypted PostgreSQL outbox and identity services remain authoritative. `notifications/providers/resend.js` implements the provider-neutral send contract using Node's native HTTPS fetch; no SDK, notification framework or dependency was added. It sends only one recipient per notification to the fixed `https://api.resend.com/emails` endpoint, rejects redirects, validates inputs, bounds response bytes and applies a 4.5-second abort deadline inside the worker's existing five-second bound. Provider exceptions, response bodies and credentials are never returned or logged.

`transport.js` selects the disabled provider or Resend. Only explicitly injected `kind: test` transports in test configuration can replace delivery in automated tests. An API key alone cannot activate sending. The adapter returns `{accepted, provider, messageId, usage}`; generic services do not interpret Resend response codes. Failures expose only normalized permanent/temporary/timeout categories, safe retry delays, configuration-pause flags and numeric usage information. The API process only enqueues; it does not run delivery workers.

Reset, verification, resends and pending email-change use the existing atomic proof/outbox/audit transaction. Password hashing, purpose-bound token hashes, expiry, single use, session revocation, account-neutral responses, shared throttling and authorization are preserved. No optional security notifications or marketing flows were added.

## Verified plan information and operating limits

Provider documentation was checked on 4 December 2026:

- [Resend pricing](https://resend.com/pricing): Free is USD 0/month, 3,000 transactional emails/month, 100/day.
- [Usage limits](https://resend.com/docs/api-reference/rate-limit): the current default is **10 API requests/second per team**, separate from sending quota. Daily quota resets at midnight UTC. Headers expose request limits and used daily/monthly quota.
- [Account quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits): other applications, keys and received mail can consume the same team's allowance. A quota error does not queue mail at Resend.

EasyFinance reserves each attempted send in a shared PostgreSQL budget transaction before contacting the provider. Independent workers serialize on the provider budget row. Default local soft thresholds are **80/day and 2,400/month**; hard configuration ceilings are **100/day and 3,000/month**. Soft thresholds deliberately defer further sends, leaving headroom. Retries and uncertain outcomes consume conservative reservations even if they do not incur another provider charge. Reservations survive dispatch rollback/crashes. Local windows use UTC days/calendar months; they are operating limits, not a representation of a provider billing cycle.

Attempts start at most once per second across participating workers. Each worker processes one message at a time; the explicit operator command handles at most ten per invocation. Keep one scheduled worker initially. Multiple invocations still share spacing/quotas, but there is no claim of a global one-in-flight semaphore. Every network call and transaction remains bounded.

Provider quota observations are merged conservatively and never reduce an active local reservation. `Retry-After` and exhausted rate-window reset headers defer work; 429 responses get at least a minute's delay. Daily/monthly quota errors pause until the local window boundary. A queued proof that would expire before its next eligible attempt is expired and its encrypted payload erased. Provider quota rejection remains authoritative; unseen external consumption cannot be inferred locally. Use a dedicated transactional team/domain and inspect actual dashboard usage before activation. There is no paid-overage or upgrade automation.

`budgetMetrics()` exposes bounded non-sensitive counters and threshold alerts. `email:work` logs only a fixed usage/limit-alert event with these counters, never recipients or message content. Monitoring must collect and alert on these events before production use. External alert delivery is not implemented.

## Environment and activation

Defaults remain `EMAIL_PROVIDER=disabled`, `EMAIL_SENDING_ENABLED=false`. Existing `OUTBOX_KEY_ID`, `OUTBOX_KEYS_JSON`, `IDENTITY_RATE_SECRET` and separate API/worker database settings are retained. New server-only configuration:

| Variable                                               | Purpose                                                         |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| `EMAIL_PROVIDER`                                       | `disabled` or `resend`                                          |
| `EMAIL_SENDING_ENABLED`                                | Explicit boolean activation flag; defaults false                |
| `RESEND_API_KEY`                                       | Provider credential; never VITE/browser configuration           |
| `RESEND_FROM_EMAIL`                                    | One validated sender mailbox; no arbitrary display-header input |
| `RESEND_WEBHOOK_SECRET`                                | Svix signing secret for the dedicated endpoint                  |
| `EMAIL_ACTIVATION_APPROVED`                            | Must be `yes` following explicit user approval                  |
| `EMAIL_DOMAIN_VERIFIED`                                | Must be `yes` after actual dashboard verification               |
| `EMAIL_TRACKING_DISABLED`                              | Must be `yes` after disabling domain open/click tracking        |
| `EMAIL_DAILY_SOFT_LIMIT`, `EMAIL_DAILY_HARD_LIMIT`     | Default 80/100; cannot exceed Free ceiling                      |
| `EMAIL_MONTHLY_SOFT_LIMIT`, `EMAIL_MONTHLY_HARD_LIMIT` | Default 2400/3000; cannot exceed Free ceiling                   |

Activation also requires HTTPS `WEB_ORIGIN`, valid payload encryption and all credentials. Flags are operator attestations, not remote proof of domain ownership or tracking settings. Missing/malformed prerequisites fail closed with generic errors. The example environment contains placeholders only. No active configuration was written.

Future activation procedure, requiring separate approval:

1. Use a domain/subdomain the user actually owns; obtain exact ownership, SPF and DKIM records from that user's Resend dashboard. Do not invent records. Coordinate existing SPF/MX policy and publish a reviewed DMARC policy for alignment/reporting. Confirm dashboard verification.
2. Choose an appropriate transactional sender mailbox. Disable open and click tracking for this domain; no tracking pixels/resources are included in templates. The send API has no invented per-message tracking override.
3. Create a sending-only API key scoped to the sending domain. Store it and the encryption keys in a reviewed server secret store. Use separate migration, API and worker identities.
4. Configure the HTTPS application origin and `POST /api/webhooks/resend` URL. Subscribe only to the supported transactional delivery events and securely install the endpoint's signing secret.
5. Review dashboard quota, billing cycle, overage settings (keep disabled), user consent, key rotation, logging, retention and operational monitoring. Approve activation explicitly before setting the three attestations and sending flag.
6. Start the explicit `npm run email:work` command through a reviewed scheduler. It processes one bounded batch, drains on SIGTERM/SIGINT and disconnects. It is never launched by `dev` or the API server. A disabled invocation exits without opening a worker database connection or making HTTP requests.

Existing runtime database guards deliberately remain limited to approved development/test databases. This block does not introduce production database infrastructure or authorize bypassing those guards.

## Payload, templates and idempotency

Provider-neutral HTML/plaintext templates include EasyFinance identity, purpose, secure action, absolute expiry and unsolicited-request guidance. Dynamic values are escaped; no remote images or tracking are present. The recipient, token and complete message envelope (including sender, origin-derived URL and content) are encrypted together at enqueue time using the existing AES-256-GCM/AAD design. Thus retries retain identical body bytes across a template/config change. A sender mismatch after configuration rotation fails closed instead of changing an idempotent request. Drain or expire old work when changing sender/provider/origin.

The stable outbox UUID is the Resend `Idempotency-Key`. [Resend documents a 24-hour retention window](https://resend.com/docs/dashboard/emails/idempotency-keys). EasyFinance refuses provider attempts at 23 hours from creation and checks proof validity with a five-second safety margin before sending. Current identity proofs expire much earlier. Unknown acceptance beyond the safe window becomes terminal failure requiring operator review/new user proof, never a blind resend. Retries never issue a new token.

A same-key/different-body conflict is permanent; a concurrent in-flight idempotency conflict is temporary. Network failures, malformed success responses and server errors are bounded retries. Invalid credentials/domain permissions pause the provider for 24 hours and terminate the affected message; correcting configuration and reviewing the pause is an operator task. Other permanent recipient/request errors terminate only the affected message. The worker retains the original maximum-attempt/lease/expiry controls.

Exactly-once external delivery is not claimed. A crash after provider acceptance but before storing its ID is ambiguous. Retry uses the same key inside the safe window; if proof expires first, the application will not send it again. A provider ignoring cancellation could accept after a local timeout. Webhooks without a stored message ID cannot safely be attached by recipient guesswork and receive a retryable response; unresolved cases require operator reconciliation. Credentials/signing-secret rotation should retain provider identity and pending-message compatibility. Signing-secret changes currently require coordinated cutover; multiple simultaneous signing secrets are not supported.

## Webhook authentication and lifecycle

`/api/webhooks/resend` is registered with a 32 KiB raw JSON parser **before** general JSON parsing and outside browser CSRF middleware. It uses server-to-server HMAC authentication, not cookies. A bounded per-process request limiter precedes parsing. Missing configuration returns unavailable; absent/invalid signatures cannot mutate records.

Verification follows [Resend's raw-body requirement](https://resend.com/docs/webhooks/verify-webhooks-requests) and [Svix's signing protocol](https://docs.svix.com/receiving/verifying-payloads/how-manual): HMAC-SHA256 over message ID, timestamp and exact raw bytes; timing-safe comparison; bounded headers; five-minute timestamp tolerance. Signature verification precedes JSON interpretation. Malformed or unsupported events are rejected. Logs never contain raw webhook payloads, addresses or token links.

The normalized provider name and unique provider message ID resolve exactly one outbox record under a row lock. The endpoint's signing secret must belong to the expected Resend team; unknown IDs, including webhook-before-commit races, return retryable 503. There is no recipient-based fallback, arbitrary outbox-ID input or public administrative state mutation. Provider IDs bind ownership to the message acknowledged for that outbox; recipient arrays in events are not stored.

[Supported events](https://resend.com/docs/webhooks/event-types) map as follows:

| Provider event           | Generic status |
| ------------------------ | -------------- |
| API acknowledgment       | `accepted`     |
| `email.sent`             | `sent`         |
| `email.delivery_delayed` | `delayed`      |
| `email.delivered`        | `delivered`    |
| `email.failed`           | `failed`       |
| `email.bounced`          | `bounced`      |
| `email.suppressed`       | `suppressed`   |
| `email.complained`       | `complained`   |

Local scheduling state remains separate (`pending`, `processing`, `accepted`, `failed`, `expired`, `cancelled`). An accepted local row may subsequently receive any of the provider delivery statuses. Delivered is provider-reported mail-server delivery, not evidence of reading or primary-inbox placement. Delayed events never trigger application resends of an accepted message. Bounce/suppression/complaint states remain terminal; provider suppression is not silently overridden.

Event IDs are durably deduplicated in the existing outbox, capped at 128 per message. Concurrent duplicates serialize. New events cannot reduce status precedence; older event timestamps cannot replace a later status. Negative terminal outcomes take precedence over earlier acceptance/delivery. Beyond the cap, processing requires review rather than unbounded payload growth. No raw event payload/history table was added. Existing outbox retention eventually removes these IDs; unknown late events then require provider-side review, not state recreation.

## Schema and privileges

`202612040001_delivery_provider` is forward-only. It adds provider/message identifiers, generic delivery status, event time and bounded event IDs to the existing outbox, with a unique provider/message index and CHECK constraints. One `notification_provider_budget` table is justified by durable cross-process quota reservations; it contains only provider names, counters and time boundaries. **39 application tables** now exist. All 38 previous tables and historical migrations are preserved.

The API role gains UPDATE only on delivery status/event time/event IDs, not provider identity, queue state or quota. The worker gains SELECT/INSERT/UPDATE on budgets, retaining restricted outbox/proof privileges. No DELETE, credential reads, financial access or DDL was added to the worker. Webhook application authorization remains signature-based; these grants are not a substitute for production database isolation review.

Only a fresh PostgreSQL 18.7 cluster at loopback port 55432 was used. The developer database was not reset, truncated, migrated or seeded. A seeded upgrade compared old-column projections across all 38 baseline tables, including an encrypted pending notification; they remained identical and the payload decrypted after migration. A backup/restore rehearsal compared row hashes, constraints/triggers and decrypted the restored fictional payload, then ran all 31 financial tests on the restored copy. Historical migration hashes are enforced in preservation checks; `outbox.prisma` changes intentionally reflect the additive migration.

## Validation and CI

| Suite                   | Passed |
| ----------------------- | -----: |
| Vitest                  |    284 |
| Live API/security       |    177 |
| PostgreSQL integrity    |     31 |
| Restored-copy integrity |     31 |
| Offline database        |     14 |
| Infrastructure          |      8 |
| Demo Playwright         |     50 |
| Real-API Playwright     |     16 |
| Total                   |    611 |

New deterministic tests inject HTTP responses; no live API keys, Resend requests or mailbox access are used. Coverage includes disabled activation, configuration validation, acceptance, immutable retry bytes, idempotency conflicts, quota/rate responses, network errors/cancellation, malformed/oversized responses, permanent errors, expiry/retention limits, signature tampering/replay, raw-body parsing, body limits, duplicate/out-of-order events, terminal states, unknown ownership, independent budget reservations and database grants. Existing financial, session, CSRF, tenant and identity tests remain intact.

Local evidence is under ignored `.tmp/10f-*`. Full checks include both builds, production bundle secret/development-marker scans, lint/formatting, Prisma validation/generation/status, health/readiness/lifecycle, backend syntax, dependency tree, npm audit and Git whitespace. The audit reports zero known vulnerabilities; no dependencies were added. The final audit refresh found low-severity minimatch advisory GHSA-3924-r96c-gp9w; the compatible development-only lockfile patch from 11.0.9 to 11.0.10 resolved it. Initial failures exposed an overlong test-provider fixture ID, a newly inserted budget's timestamp boundary and a changed template action label; these were corrected without removing assertions. Final quota fixtures use explicit time boundaries so month-end and near-midnight runs do not assume a daily reset occurs after proof expiry. The final reruns passed 284 unit/component and 177 API cases; socket-based tests required local sandbox escalation.

An initial demo run encountered two health-connection failures during a development-server restart after source edits. Failure traces were preserved; the complete rerun with stable source passed all 50 demo and 16 API browser cases without assertion changes.

The original three GitHub Actions jobs remain. Global CI defaults explicitly disable email sending, tests inject their clients, and no Resend secrets are required. Existing test discovery includes the new cases. Bootstrap provisions the reviewed grants; preservation now covers eight baseline database files and all 49 authoritative assets. Local backup/upgrade rehearsals remain separate from hosted CI. No updated hosted run is claimed.

Identity browser workflows cover desktop 1440×900 and mobile 390×844; captures are in `test-results/block10f-layouts/`. They verify proof consumption/replay, fragment removal, unavailable delivery, account status, no storage of tokens, page errors and overflow. Recovery-shell text now describes service availability without permanently claiming delivery is unavailable after future activation. All six reset, invalid-link and account-security captures were visually inspected for readable wrapping and controls. The visual design is unchanged. Other browser engines, live email-client rendering and real provider behavior remain unverified. Existing non-fatal pg adapter concurrency and router-history warnings remain outside this block's changes.

## Provider replacement and remaining prerequisites

A future SES/Postmark adapter should implement the same envelope/acceptance/failure contract and normalize its webhook events into `recordDeliveryEvent`. Register it in `transport.js` and configuration validation, specify its own safe idempotency horizon and quota policy, then add deterministic contract tests. No financial, React or token-repository rewrite is needed. The current 23-hour refusal policy is conservative and must be reviewed for a replacement provider. Drain/expire old queued work before switching; never resend a stored Resend request through another provider under the same local identity without reconciliation. No additional provider is implemented.

Still needed from the user: an owned verified sender domain, exact dashboard DNS records, sending-only credentials, webhook signing secret, HTTPS hosting/application origin, secure key custody and explicit activation approval. Production also needs scheduled processing/maintenance, quota/delivery alert collection, verified billing-cycle policy, reconciliation procedures, incident/key-rotation rehearsal, real-provider validation under separately approved sends, hosting security headers and production database configuration review. This implementation is ready for code review after local validation, not production deployment.
