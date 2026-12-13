# Block 10H — backup, recovery and operational monitoring

Reviewed 13 December 2026 (Australia/Sydney), branch `feat/backend-10h`, baseline `e09e6fe529c8395dfb7c36ad7ba7456d73b6ab39`. This report supplements prior block reports. The user reports baseline CI #15 passed; hosted CI has not run for these changes. No deployment, purchase, live schedule, external storage/alert connection, real email or developer-database operation was performed.

## Implemented boundaries

The resumed implementation adds an encrypted logical-backup store, guarded PostgreSQL 18 dump/restore orchestration, retention, local operational diagnostics and an alert adapter with persistent suppression. It extends the existing fictional restore rehearsal and three-job CI. No dependency, financial calculation, frontend screen, Prisma model, migration, seed or database baseline was changed. All 39 application tables remain; `_prisma_migrations` is an additional metadata table.

The executable commands deliberately accept only acknowledged local disposable resources. They are **not ready-to-enable production jobs**. The portable format and adapter contracts support a future hosted implementation, but destination approval, verified TLS, remote persistence, scheduling, credentials and operational ownership must be supplied and tested separately. Nothing activates merely by setting a Railway variable.

| Entry point                                         | Responsibility                                                                                            |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `scripts/operations/backup-store.js`                | Encryption, authenticated manifest, verification, retention, restore receipt, disabled storage contract   |
| `postgres-backup.js`                                | PG18 tool checks, restricted dump identity, bounded child processes, fresh-target restore                 |
| `backup-rehearsal.js`                               | New fictional source and restore databases, comparison, restricted Prisma probe, restored financial tests |
| `backup-cli.js` / `npm run operations:backup`       | Explicit fictional-source backup and retention; no upload                                                 |
| `monitor-cli.js` / `npm run operations:monitor`     | One-shot local operator diagnostics; no public endpoint                                                   |
| `monitoring.js`, `log-signals.js`, `alert-state.js` | Safe aggregates, thresholds, bounded log input and persisted alert suppression                            |
| `apps/api/src/security/metrics.js`                  | Fixed-cardinality HTTP request/error windows                                                              |
| `scripts/ci/postgres-tools.js`                      | Use the isolated PostgreSQL 18 CI service's dump/restore binaries                                         |

## Backup format, consistency and encryption

`pg_dump --format=custom --no-owner --no-acl` supplies PostgreSQL's consistent logical snapshot. Its stdout streams directly through AES-256-GCM to `dump.enc`; no plaintext dump file is created. Nonzero dump exit rejects the stream even if stdout contained data. Dump and restore children have 120-second deadlines, SIGTERM followed by SIGKILL, a five-second connection/lock timeout and 120-second statement timeout. Rehearsal subprocesses have a three-minute deadline. These small-fixture limits need deliberate sizing for hosted datasets.

`BACKUP_KEY_HEX` is an explicit random 32-byte key, encoded as 64 hexadecimal characters; missing, malformed and trivially weak values fail closed. HKDF-SHA256 derives separate encryption and manifest-authentication keys. Each backup has a random UUID and 96-bit nonce; the UUID is authenticated as GCM additional data. The manifest records format version, UUID, UTC creation time, PG major 18, 39-table baseline, baseline-file SHA-256, encrypted byte size, duration, nonce, GCM tag and ciphertext SHA-256. HMAC-SHA256 authenticates the complete manifest. The baseline hash is an expected repository identity, not proof of arbitrary source schema equivalence; the rehearsal separately compares actual database objects.

Directories are mode 0700, files 0600, with exclusive file creation and rejection of symlink/world-readable artifacts. A unique partial directory becomes visible only after streaming completes and files are flushed. Normal failure removes only that invocation's known partial files. SIGKILL/power loss can leave a partial directory and lock: these are not accepted as backups, and locks are never automatically broken. File flushing and rename are not a claim of replicated or power-loss-proof storage. The operator must control the root and its ancestors; this is not protection against a compromised local owner or root user.

Restore authenticates and decrypts the entire artifact into a discard sink before any plaintext reaches `pg_restore`, then streams a second authenticated pass into `--single-transaction --exit-on-error`. Authentication failure, incomplete output, missing files, wrong key or baseline mismatch fails closed. No `--clean`, overwrite, reset or arbitrary destination parameter exists. `restoreFresh` creates a random new database only on the acknowledged disposable CI cluster. Failed targets are retained for inspection and never promoted.

### Key custody and recovery

Keep the backup key outside PostgreSQL, source control, images, logs and backup storage credentials. Production needs a separately controlled secret store and independently recoverable administrator escrow. Maintain an external mapping of backup UUIDs to key versions: this format has no embedded key-management service. Rotation means new backups under a new key and a separately retained old key until every old recovery point expires. Do not delete old keys based on the newest backup alone. Retention with a wrong key quarantines artifacts rather than deleting them. Compromised-key recovery requires new trusted backups and credential rotation; encryption does not prevent a privileged attacker deleting ciphertext.

The outbox has its own independent encryption key ring and key identifiers. Restoring the database without that ring does not recover queued sensitive links. Restore the appropriate identity rate-limit secret/configuration too; revoke sessions and outstanding proofs when compromise warrants it. Losing all copies of the backup key makes the backup unrecoverable. The fictional rehearsal intentionally keeps both encryption keys only in memory; its retained ciphertext is evidence, not a usable long-term recovery point after the process exits.

## Retention, storage and scheduling

Defaults are seven daily and four weekly points, configurable with `BACKUP_DAILY_POINTS` (1–365) and `BACKUP_WEEKLY_POINTS` (0–52). The newest verified backup is always protected. Within rolling age windows, retain the newest per UTC day and per seven-day epoch bucket, capped at the configured counts; overlapping points count once. This is not ISO calendar-week scheduling. Future-dated artifacts are protected for clock investigation. Corrupt, unknown and unverified entries remain untouched and raise diagnostics. Deletion only touches the exact two files in an identified verified backup directory; unrelated content is preserved.

An exclusive root lock serializes creation, retention and alert-state writes. A session advisory lock serializes dump jobs against the same source database even across storage roots. Overlap fails instead of queuing unbounded jobs. A crashed lock requires administrator verification that no owning job remains. External distributed retention locking is still an adapter requirement.

The storage contract is `putIfAbsent` with an explicit acknowledged receipt, plus future get/head/list/delete operations. Only a disabled implementation and isolated fake receivers exist. A real S3-compatible adapter must add TLS, scoped private credentials, immutable object names, checksum validation, conditional writes, bounded retries/multipart cleanup and independently controlled retention. Never mark upload success from a generic HTTP response without the adapter's validated receipt. Never use a public URL or store the sole recovery copy on the database volume. Do not apply a bucket age rule that can erase the last good point.

Proposed schedule, **not installed**: daily 03:00 UTC backup, diagnostics every 15 minutes, monthly isolated restore rehearsal and pre-migration recovery verification. Prefer a provider-native run-to-exit job; an isolated administrator-managed process is the portable alternative. An external scheduler adds credentials/network exposure without an initial benefit. There is no HTTP backup trigger. Railway cron skips a scheduled run while its predecessor remains active and does not terminate that predecessor automatically; process deadlines and overdue alerts remain necessary. See [Railway cron behavior](https://docs.railway.com/cron-jobs).

## Monitoring and alerts

Existing `/api/health` and `/api/ready` contracts remain unchanged. Backup failure does not imply the API process is dead; readiness alone is explicitly insufficient for operational protection. The separate diagnostics command checks both endpoints, restricted database connectivity and aggregates, authenticated backup age/integrity and the latest HMAC-authenticated successful rehearsal receipt. Exit 0 means no evaluated alerts, 2 means alerts, and 1 means diagnostic/configuration failure. Backup/rehearsal failures return nonzero with a fixed timestamped event.

Optional `OPERATIONS_SAMPLE_FILE` (at most 16 KiB) supplies host observations; `OPERATIONS_LOG_FILE` (at most 1 MiB) supplies timestamped JSON lines. Only finite aggregates reach output. Logs use a one-hour window. Missing evidence produces unknown warnings, not invented healthy values. API request/error counters emit after 60 seconds on the next completed request or after 1,000 requests; there is no idle flush, so absent HTTP observations remain unknown. Startup counts are observations, not an authoritative restart inventory. Provider volume usage is preferred: `pg_database_size / storageCapacityBytes` is only a database-size proxy and omits WAL, other databases and filesystem overhead.

| Condition                                                                    | Warning     | Critical    |
| ---------------------------------------------------------------------------- | ----------- | ----------- |
| Verified backup age                                                          | 26 hours    | 48 hours    |
| Successful restore rehearsal age                                             | 30 days     | 60 days     |
| Storage used                                                                 | 80%         | 90%         |
| Pending/processing outbox                                                    | 100         | 500         |
| Daily email quota                                                            | 80%         | 100%        |
| Failed deliveries created in last 24h                                        | 5           | 20          |
| HTTP 5xx window                                                              | 5%          | 20%         |
| Observed startups in one hour                                                | 2           | 5           |
| Enabled worker heartbeat age                                                 | 120 seconds | 360 seconds |
| API/DB unavailable; backup failure/corruption; restore/configuration failure | —           | Immediate   |

Threshold overrides are validated in the evaluator. Quota uses the configured `EMAIL_DAILY_HARD_LIMIT`, default 100, against the greater of reserved/observed usage for the current UTC day. Provider observations are conservative and may lag; this is not a fresh provider API query. Delivery failures are grouped by creation date, not exact failure time. Set `workerEnabled` explicitly; a deliberately disabled worker is not treated as missing. A separate observer is necessary to detect a dead host or missing diagnostics job.

Alerts contain only a finite code and warning/critical severity. Same-severity repeats are suppressed for one hour, escalation is immediate, and at most five attempts occur per run. Failed deliveries also consume the limit and suppression window. Protected `.alerts.json` state survives process restarts; recovery clears suppression. External alerting returns disabled, never success. A fake receiver tests delivery semantics. No credentials, recipients, financial records, routes or account labels are emitted by these new metrics. Backup operator credentials can read all tenant data and must never become application/API credentials.

## Local execution and restore evidence

Provision a **new isolated** PostgreSQL 18 cluster and `easyfinance_test_disposable_ci`; use a private ignored environment file. Do not repoint these commands to the developer database. Required acknowledgments are `EASYFINANCE_DISPOSABLE_DB=yes`, `EASYFINANCE_BACKUP_REHEARSAL=yes`; use PG18 `PG_BIN` locally. `npm run operations:rehearse` creates its own random fictional source/restore names and temporary restricted roles. For diagnostics, also set `EASYFINANCE_OPERATIONS_TEST=yes`, local `OPERATIONS_API_ORIGIN`, explicit `BACKUP_DIRECTORY` and the corresponding key. No secret values belong in command history or documentation.

The 13 December run used a newly initialized PostgreSQL **18.7** cluster on loopback **55433**. It did not connect to developer port 5432. Evidence is ignored/private under `.tmp/backup-rehearsal-e234cd375ec5/`: encrypted dump/manifest, `verification.json` and `restored-integrity-tests.txt`. All 40 table row counts/hashes (39 application plus migration metadata), constraint definitions, noninternal trigger definitions and encrypted identity/outbox payloads matched. All 31 restored financial tests passed. The dump identity had SELECT/USAGE only and no superuser, role/database creation, RLS bypass or schema creation privileges. A separate restricted restored role connected through Prisma and read financial accounts. Runtime role grants are not restored from the dump.

Roles, passwords, ownership, default privileges and cluster globals require a separate reviewed provisioning procedure. The dump intentionally omits owners and ACLs. Provision migration/admin, runtime, worker, monitoring and backup identities independently; keep only required grants, inspect extensions from the preserved schema, and compare constraints/triggers before cutover. The baseline does not require an added extension. Local rehearsal databases and private evidence are retained for inspection; the owned cluster is stopped after testing. CI disposes its service container automatically. Do not use a generic DROP/cleanup script on a shared cluster.

## Recovery runbooks and targets

**Backup overdue/failure:** acknowledge the incident, inspect finite events and scheduler status, verify available storage/permissions and PG18 client, check key custody and the job lock. Do not delete a lock until its process is confirmed absent. Preserve the last good artifact; quarantine corrupt files, rerun the isolated verification and check a new successful receipt before resolving the incident. Repeated failures escalate to the named operator.

**Recovery incident:** stop affected writers and keep notification delivery disabled; preserve the source and evidence. Select a verified point and key, approve a new isolated destination, authenticate the complete archive, provision compatible PG18 and restore transactionally. Compare all expected objects, row hashes where available, financial invariants, identity/outbox data and least-privilege application connectivity. Restore separately held secrets/grants. Determine expired/replayed email and session handling before enabling workers. Perform user-visible reconciliation and approved connection cutover only after evidence review. Retain the old source for rollback and investigation; application rollback does not reverse database changes.

**Storage/quota/backlog:** inspect host volume metrics and oldest queue age; increase capacity only with approval, never remove WAL or database files manually. Keep sending disabled on quota/configuration incidents, investigate safe failure categories and recover leases through the existing worker lifecycle. Do not bypass quotas or manually replay sensitive emails.

For private fictional staging, propose RPO up to 24 hours and RTO four hours, conditional on a successful daily independent backup and an available operator. These are planning targets, not guarantees. For actual financial records, daily-only recovery exposes up to a day of receipts and edits and should not be accepted silently. Propose PITR with a monitored target RPO of 15 minutes or less and RTO two hours, plus independent encrypted logical recovery points. Neither target is proven: hosted archive lag, database size, restore throughput, key access, staffing and reconciliation must be measured. Tiny local fixture timings do not establish production RTO.

## Railway options and cost assumptions

Official references checked **13 December 2026**, USD before tax, usage estimates rather than quotes. Recheck at provisioning.

- [Plans and resources](https://docs.railway.com/pricing/plans): Hobby minimum $5/month credited toward usage; Pro $20. RAM $10/GB-month, CPU $20/vCPU-month, service egress $0.05/GB, volume storage $0.15/GB-month. Hobby's default volume ceiling is 5 GB. No resource purchase is authorized.
- [Volume backups](https://docs.railway.com/volumes/backups): daily/weekly/monthly retention is 6/27/89 days; incremental changed data is billed at volume rates. Hobby does not automatically enable schedules. Manual backup size is limited to half the volume capacity. These provider snapshots do not implement this repository's 7/4 logical policy or independent off-site protection.
- [PITR](https://docs.railway.com/volumes/point-in-time-recovery): PostgreSQL archives compressed WAL with pgBackRest, weekly full/daily differential backups and four retained full backups. Bucket outages can leave archive gaps. Restore creates a new sibling service; cutover remains manual. There is no separate PITR fee, but compressed uploads consume service egress and bucket storage. Availability and archive health must be confirmed on the selected image/plan.
- [Buckets](https://docs.railway.com/storage-buckets): $0.015/GB-month, free bucket API operations and egress; uploads from a service still incur service egress. Buckets are private, but current documented limitations include no server-side encryption, object versioning or object locks. Application encryption is essential; an independent account/provider with reviewed immutable retention remains necessary for stronger deletion/disaster protection. Its price is not included below.
- [Metrics](https://docs.railway.com/observability/metrics) cover CPU, memory, traffic, volume and public-edge HTTP statistics. [Native monitors](https://railway.com/guides/alerts-crashes-failed-deploys) require Pro according to the current official guide. After provisioning, manually add CPU/RAM/disk/network thresholds in Observability and review crash/deployment webhooks; authorize recipients separately. Hobby must not be budgeted as including those monitor alerts. No platform webhook was connected.

Illustrative calculations: at most 11 distinct 0.1 GB logical points require about 1.1 GB steady storage ($0.0165/month in a Railway bucket); 30 uploads cost about $0.15 service egress. A 1 GB dump scales these to $0.165 storage and $1.50 upload egress. Corrupt/future artifacts and temporary overlap require extra headroom; full logical dumps do not share snapshot blocks. PITR example: 1 GB compressed WAL/day plus 4 GB monthly base/differential uploads costs roughly $1.70 upload egress and $0.48 for a 32 GB archive; actual WAL and backup churn must be measured.

A fictional staging allowance of 1 GB aggregate RAM, 0.1 average vCPU, 1 GB DB volume and 1 GB monthly ordinary egress is about $12.20 usage, plus backup job compute/storage/egress (roughly $12.37 with the 0.1 GB logical example). Hobby's $5 is a minimum credit, not an extra $5 in this illustration. A production planning example of 2 GB RAM, 0.2 vCPU, 5 GB volume and 5 GB ordinary egress is $25 usage; illustrative PITR adds $2.18, before snapshots, independent storage, restore drills and alert operations. Budget at least $30–40/month plus the separately quoted independent copy, and revise from measured usage. These are assumptions, not a capacity recommendation or SLA. Reuse built-in metrics and these finite logs; no paid monitoring SDK was introduced.

## CI, executed checks and preservation

Three jobs remain: `quality`, `demo-browser`, `database-api`. Quality adds offline operations tests; database-api adds the encrypted fictional restore rehearsal. Its PG18 tools execute inside the existing isolated service container, avoiding runner client-version assumptions. No production secrets or external destinations are required. Backup evidence is excluded from CI upload allowlists and Docker contexts. Hosted execution of the changed workflow, including its new tool wrapper, remains pending.

| Executed suite               |  Passed |
| ---------------------------- | ------: |
| Vitest                       |     292 |
| Live API/security            |     177 |
| PostgreSQL integrity         |      31 |
| Restored-copy integrity      |      31 |
| Offline database             |      14 |
| Infrastructure               |       8 |
| Demo Playwright              |      50 |
| Real-API Playwright          |      16 |
| HTTPS production workflows   |       2 |
| Backup/monitoring operations |      32 |
| **Total cases/workflows**    | **653** |

Desktop 1440×900 and mobile 390×844 passed demo, persistent API and HTTPS regressions. No UI redesign or source changes were made. Additional non-counted checks: encrypted rehearsal/object comparison, restricted-role operator diagnostics, both production builds and production-code checks, runtime/migration Docker builds/startup/security, API health/readiness/SIGTERM lifecycle, ESLint, Prettier, Prisma validation/generation/status, native backend syntax, dependency tree, npm audit and Git whitespace/preservation checks. Audit reports zero known vulnerabilities; this does not prove absence of security defects.

Initial Vitest execution hit sandbox socket restrictions and two timestamp expectation mismatches. The expectations now explicitly validate ISO timestamps while retaining exact field and redaction assertions; the permitted local-socket rerun passed. An ESLint caught-error rule required documenting intentional error-detail redaction. Retention review added explicit bucket-count caps and boundary tests. Diagnostics now fail closed when readiness throws after successful liveness; a regression test covers this path. A temporary smoke-script lint failure was resolved by retaining that script as a non-source test artifact. No assertions were removed or skipped. All 49 asset hashes and 10 protected database foundation files match; existing four migrations and seed remain unchanged.

## Activation checklist and remaining limits

Before production use, an administrator must approve: environment/region and recovery objectives; separate backup/restore/monitor roles and verified TLS; key escrow and rotation inventory; independent private immutable storage with tested adapter permissions; a dedicated PG18 operational image; schedule/deadline sizing; host capacity/log collection; real alert routing and ownership; restore frequency and evidence retention; incident reconciliation/cutover procedure; and a hosted restore drill including globals, grants, secrets and delivery suppression. Confirm all expected data is backed up, including any future external attachments.

No remote upload, active schedule, live alert delivery, PITR activation, provider durability, hosted TLS/network path or production RPO/RTO was validated. Same-host fictional backups are test artifacts only. Full verification reads each archive before retention/diagnostics, so large archives need measured time/I/O budgets. Local locks and filesystem assumptions do not establish distributed storage correctness. PostgreSQL logical backups do not provide continuous recovery. The application is ready for review and a separately authorized CI push, not production release. Block 10I has not started; no stage, commit or push was performed.

## Clean-runner directory hotfix — 13 December 2026

Hosted CI exposed an initialization assumption: non-recursive creation of `.tmp/backup-rehearsal-…` failed with `ENOENT` when `.tmp` did not exist. `createRehearsalDirectory` now creates the parent recursively with mode 0700, rejects symlink or group/world-writable parents, and exclusively creates the unique child with mode 0700. Existing safe parents are not chmodded; name collisions still fail rather than reuse evidence directories. Encryption, restore, retention and cleanup behavior are unchanged.

Two added regressions cover missing-parent initialization/permissions/collisions and unsafe parents. Hotfix validation: **34 operations tests**, **31 isolated database tests**, **31 restored-copy tests**, and the encrypted rehearsal/object comparison passed. The complete rehearsal ran from a fresh repository copy whose `.tmp` was explicitly confirmed absent, using only the isolated PostgreSQL 18.7 cluster on port 55433. Lint, formatting, whitespace and preservation checks passed. Existing migrations, seed, 39 tables and 49 assets are unchanged. The previous full-regression counts above remain historical; unrelated browser/build suites were not rerun for this directory-only fix. Hosted CI verification of this hotfix remains pending. No generated artifacts or secrets are part of the change.
