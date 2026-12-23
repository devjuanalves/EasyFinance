# Block 11B — hosted operations evidence

21 December 2026. Existing `feat/beta-11b`, HEAD `5154769b7e946350256254e1b5620475511164e7`. No commit, push, deployment, invitation, live database write or developer database access was performed in this continuation.

## Release identity

Railway web deployment `193c7247-b512-4a38-b580-9cfaa6192d3d` remains successful at https://easyfinance-web-beta.up.railway.app. Its source snapshot is `570b52e2-fe12-4e6c-b8a3-5d3a8bc2cf97`; it has no Git commit/branch provenance. It was a local upload, not deployment of baseline HEAD alone.

All 209 files in the retained `.tmp/11b/deploy-web` upload match their current repository counterparts. The source manifest SHA-256 is `9a04b9e1f60e73f4982d7e9ee40748b5a93b7167ddc4a988c4af90c8e0c3db68`. Read-only SSH independently compared 82 deployed backend/shared source files and package metadata: zero mismatches. The running image reports Node v24.19.0, x64. A separate process inspection confirmed application PID 1 runs as UID 1000; the SSH diagnostic process runs as root, so its UID was not misreported as the application UID. This does not prove the generated frontend bundle or dependency layers are bit-identical to a fresh build, and no immutable web image digest was obtained. Docker base tags and distribution upgrades remain mutable.

The uncommitted implementation comprises beta policy and invitation/suspension/migration operator scripts; authorization/session/registration integration; contact configuration and UI notices; CA support; tests and documentation. The large App.jsx diff is predominantly indentation around the beta notice wrapper. Original Dockerfile, dependency lockfile, schema, migrations and seed are unchanged. Before the next deployment, review and commit the complete existing Block 11B change set, including currently untracked scripts/tests/docs, then obtain actual hosted CI results and explicitly approve deployment of that commit. Do not commit `.tmp`, backups, keys or test artifacts. GitHub automatic deployment remains unconfigured. No commit was created here.

Railway reports rollback eligibility for earlier deployment `fc9766c2-c769-4f6b-9b9c-a8caa114e044`. This is availability evidence, not a performed rollback rehearsal. A rollback must be explicitly approved, checked for configuration compatibility and followed by health/readiness checks; never restore a database merely to roll back application code.

## Actual hosted backup and isolated restore

Railway returned zero native volume backups, no schedules and no monitors. The manual native backup request was refused because this workspace is not on Pro; no backup or plan change resulted. Native Railway backup creation is therefore **blocked**, not passed.

A read-only `pg_dump -Fc --no-owner --no-acl` of the actual hosted `easyfinance_beta` database was transferred through authenticated Railway SSH. Before dumping, the target was verified as the expected database with 43 application tables and zero users. The archive was encrypted using the existing authenticated backup store, with a newly generated local mode-0600 key; no plaintext archive was written. Backup ID: `d9c6999f-6101-44b1-9367-2af61a95fe67`; creation time: `2026-12-21T09:24:30.889Z`; encrypted size: 215395 bytes; encrypted payload SHA-256: `c1af6f718d26a83730b68102896c8f289d04e5625238e99602ca4a93183f21ba`.

The authenticated archive was restored into a newly initialized, loopback-only PostgreSQL cluster on port 55439, database `easyfinance_test_disposable_restore11b`. The live volume was never restored over. Before introducing fictional fixtures, all 44 public-table row snapshots matched the hosted source (43 application tables plus migration metadata). Both catalogues contained five completed migrations, zero users, 644 constraints and 21 non-internal triggers. The first row comparison used different default timezones; rerunning both sides in UTC produced an exact match.

The existing financial integrity suite then ran against **only the restored copy**: **31 passed, zero failed/skipped**. It seeds fictional fixtures there. The isolated cluster was stopped afterwards. Source users and financial records were not changed. This demonstrates current empty-cohort recovery, not recovery of future populated tester accounts or every MFA/outbox state. Roles, grants, platform variables and encryption-key custody require separate recovery; `--no-owner --no-acl` intentionally does not restore access configuration.

Evidence is ignored under `.tmp/11b-operations/`: encrypted backup/manifest, `recovery-result.json`, `row-comparison.json`, `restored-integrity.log`, source/runtime comparisons and operator scripts. The recovery key is local and excluded from Git. The backup and key are currently on the same operator workstation: this is **not independent disaster-recovery storage or approved key escrow**. Establish approved separate storage, scheduling, retention and restoration/key-custody ownership before invitations.

## Hosted checks and operational gaps

Fresh HTTPS checks returned health 200/ok and readiness 200/ready. Readiness headers include HSTS, no-store, no-referrer, nosniff and exact application-origin CORS. Public beta metadata remains enabled with null support/privacy contacts. These point-in-time requests are not continuous monitoring or authenticated acceptance tests.

Database inspection reported PostgreSQL 18.7, 43 application tables, private connectivity, no public TCP proxy, no blocked queries/deadlocks and a standalone database without HA/PITR. The official PostgreSQL image is recognized, but this does not remove the previously reported support limitation caused by manual database configuration. Preserve the live service and volume. The smallest immediate correction is an owned, verified backup/restore process; a support-scope clarification or Pro upgrade requires separate owner action, not database replacement.

No scheduled backup, platform monitor, tested failure notification or rollback rehearsal exists. Health probes alone do not close this gap. Select an owner-approved alert destination and test delivery; arrange an approved backup schedule/storage method or authorize the required Railway plan change. No new billable services or plan upgrades were created.

The deployed target-image vulnerability disposition and verified narrow reverse-proxy trust remain pending. Earlier local ARM64 scan conclusions cannot certify this x64 release. No scanner findings were suppressed or declared fixed. No new image scan was completed in this continuation.

## First-tester decision

**Not ready to enable the first two testers.** Required concrete actions:

1. Supply and verify dedicated support/privacy addresses; configure them only after approval. The current null contacts and empty invitation registry remain deliberate.
2. Review and approve adequate eligible common/compromised-password coverage, then install the pinned corpus. The existing candidate has only 331 eligible entries of 99839 and remains unapproved/uninstalled; it is not sufficient evidence to clear this gate.
3. Establish scheduled recoverable backups with independent storage/key custody, and test a useful failure alert and application rollback procedure. Today's actual restore closes only the one-time logical recovery check.
4. Resolve the deployed x64 image findings and proxy/rate-limit disposition; do not transfer old architecture-specific acceptance implicitly.
5. Review/commit the complete local release, run hosted CI and approve the next Git-backed deployment. The present live upload remains operational but lacks commit provenance.
6. After those approvals, explicitly authorize two synthetic cohort accounts and execute hosted invitation, MFA, persistence, tenant-isolation and revocation acceptance. Those workflows remain unexecuted here because invitations are disabled and live writes were prohibited.

Commercial production and real-financial-data release remain separate approvals. No external invitations or real emails were sent.

## Validation scope

New evidence: hosted logical restore, 44 table row comparisons, 31 restored financial tests, 209 upload-source comparisons, 82 running-source comparisons, health/readiness/metadata checks, preservation of all 49 authoritative assets and ten protected database files, full Prettier verification and Git whitespace check. No application source was changed in this continuation. Earlier 311 Vitest, 230 API and 24 API-browser results remain prior-session evidence, not reruns. Native backups, continuous alerts, two-account hosted acceptance, new image scanning and hosted CI are not claimed as passed.
