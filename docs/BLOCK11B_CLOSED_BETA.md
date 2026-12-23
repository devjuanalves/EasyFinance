# Block 11B — Railway technical deployment, invitations disabled

20 December 2026. Branch `feat/beta-11b`, baseline `5154769`. Owner approved the existing resource plan, US$20 alert and US$30 monthly workspace cap. No Git commit/push or developer database change was performed.

## Actual resources

Project `e6809df6-5ac8-4345-9324-947335b12527`, separate beta environment `19104a2b-6bac-451f-a5da-94f6ea526430`. The empty production environment is untouched. Web, private PostgreSQL and one-shot migration services reuse the existing Docker/Express/Prisma architecture. The application is deployed at [EasyFinance Private Beta](https://easyfinance-web-beta.up.railway.app). Final web deployment: `193c7247-b512-4a38-b580-9cfaa6192d3d`. Migration deployment: `23cd7f7c-453d-4f39-86e4-a74c4f3d2c58`. Railway reports both successful; actual HTTPS and database checks are recorded below.

PostgreSQL 18.7 was checked over authenticated SSH. Initial startup failed because PGDATA pointed at a mounted filesystem containing lost+found; changing it to `/var/lib/postgresql/data/pgdata` corrected initialization without deleting the volume. Railway warns that manually configured database variables place this database outside its managed database support scope. Operator responsibility for recovery is explicit.

Verified before migration: intended database `easyfinance_beta`, zero public tables, TLS enabled, private hostname present in server certificate SAN, no domain or public TCP proxy. An empty schema snapshot was retained locally before applying the five unchanged migrations using the guarded one-shot migration image. Migration reported success; independent PostgreSQL queries confirmed **43 application tables**, **five completed migrations**, **zero users**. No seed was run. Runtime role `easyfinance_beta_app` has 13 explicit grants copied from the existing reviewed CI bootstrap, no superuser/createdb/createrole/replication/bypass-RLS/schema-CREATE powers. No blanket ALL TABLES grant or schema ownership is introduced. Migration credentials are separate from the ordinary API role.

## Closed access and contacts

`BETA_MODE=closed`, `MFA_ENFORCEMENT=all` and `BETA_INVITATIONS_JSON=[]` are configured. Empty invitations deny all beta login/registration; there are no tester accounts. Email delivery remains disabled. Production password screening is unchanged and fails new-password creation closed when no approved corpus is installed.

Public name: EasyFinance. Notice: EasyFinance Private Beta. `BETA_SUPPORT_EMAIL` and `BETA_PRIVACY_EMAIL` remain unset. `BETA_CONTACTS_VERIFIED=no`. The public `/api/v1/auth/beta-policy` endpoint returns only the beta name, enabled state and explicitly verified contacts; it never returns invitation metadata. The UI shows pending contacts instead of invented addresses or a registered-company claim. A nonempty invitation registry fails configuration validation without verified contact settings. This is operator attestation, not automated mailbox ownership verification.

Invitations use 32-byte random codes, SHA-256 lookup, exact normalized email, 48-hour operator-generated expiry and a preassigned UUID. The fixed user primary key prevents concurrent or repeated redemption from creating multiple accounts, including after email changes. Cohort membership is checked at login, session issuance and active-session access. Removing a UUID denies access, but operators must use the suspension procedure for durable account disabling and proof/session revocation before any future re-addition. No financial records are deleted by suspension.

`node scripts/beta/invitations.js INPUT_JSON PRIVATE_OUTPUT_JSON` creates a private exclusive mode-0600 bundle only after contact prerequisites. Keep it outside Git; configure only hashes and deliver each raw code individually through an owner-approved private channel. Preserve existing UUIDs when updating the cohort; never regenerate the registry for existing users. Maximum ten accounts. Do not run or enable this procedure until the owner approves contacts, corpus and tester security prerequisites.

`node scripts/beta/suspend-account.js UUID` requires the approved production-mode staging database configuration and `BETA_ACCOUNT_SUSPEND_ACK=yes`; it disables the cohort user, revokes sessions and outstanding proofs transactionally while preserving financial data. Its actual hosted account workflow remains unexecuted because the cohort is empty. Data deletion needs a separately reviewed retention/deletion procedure; no destructive operator shortcut was added.

## Deployment and recovery boundaries

The guarded `scripts/beta/hosted-migrate.js` requires exact project/environment/service/host/database and explicit migration acknowledgement. It uses verified TLS with the CA supplied through Railway settings. It does not reset data or run seed. Ordinary app startup never migrates. `DATABASE_CA_PEM` supports a managed CA value; it cannot be combined with `DATABASE_CA_FILE`, and certificate verification remains required.

This technical release uses source-only local upload contexts derived from the repository, not a Git commit or push. Contexts exclude .env, keys, test output, corpus material and node_modules. The canonical Dockerfile remains unchanged; the generated operator context selects its existing migration stage and adds the guarded runner. Future continuous deployment must be linked to the approved reviewed branch after commit/push authorization and passing hosted CI. Automatic GitHub deployment is not configured.

Proxy trust remains disabled rather than trusting arbitrary forwarded headers. This is conservative against IP spoofing but can aggregate rate limiting behind Railway; verified narrow proxy configuration is required before testers. TLS termination and deployed headers must be smoke-tested. Public readiness is not continuous monitoring.

The 21 December hosted logical backup and isolated restore are complete; see the operations evidence below. Scheduled independent storage, tested alerts, incident contacts, separate key custody and hosted rollback remain pending before external invitations. No real emails, financial accounts or real financial data are authorized.

## Validation and blockers

- Full local check: 311 Vitest tests in 25 files, lint, formatting and demo build passed.
- API regression after contact changes: 230 passed, zero failed/skipped, against the isolated localhost:55435 test cluster.
- Full API browser rerun after contact/TLS changes: **24 passed**, 12 desktop and 12 mobile, zero failures. Final copy-only changes additionally passed **22 authentication tests** and the API production build.
- Targeted strict-TLS/beta policy tests after CA support: 13 passed.
- Preservation: all 49 assets and ten protected database foundation files matched; no schema/migration/seed edits.
- Actual hosted HTTPS health returned 200 / `ok`; readiness returned 200 / `ready`. Public beta metadata returned null support/privacy contacts.
- Hosted smoke checks at **1440×900** and **390×844** verified signup layout, beta notice, pending contact dialog, no horizontal overflow and no page errors. Screenshots were inspected in ignored `test-results/block11b-hosted/`.
- Hosted expected-denial checks: unauthenticated financial access **401**, valid-contract uninvited registration **403 INVITATION_REQUIRED**, missing CSRF **403 CSRF**. The initial malformed smoke request used `name` instead of `fullName`, received 400 and was corrected before the successful denial check; no application assertion was weakened.
- Independent PostgreSQL follow-up confirmed **zero users** after rejected registration and actual runtime sessions using **TLSv1.3**.
- First app deployment failed because Railway probed default port 8080 while Express used 3001. Explicit `PORT=3001`, `API_PORT=3001` and dual-stack `API_HOST=::` corrected startup without weakening readiness. The final release uses `/api/ready` with a 120-second startup deadline.
- Both demo and API production builds passed. Final lint, formatting, whitespace and preservation checks passed. No hosted GitHub CI execution is claimed. Full legacy demo-browser/database/backup suites were not rerun in this operational continuation; earlier baseline results are not relabeled as new evidence.

The [pinned corpus review](BLOCK11B_PASSWORD_CORPUS_REVIEW.md) is **not approved**. Only 331 of its 99,839 entries match the new-password length policy. Contacts, adequate corpus coverage, target-image vulnerability disposition, hosted backup/recovery, monitoring, proxy verification, legal/privacy review and two independent tester acceptance remain invitation blockers. Existing high-severity image findings have not been accepted or declared fixed. No production or real-data release approval is implied.

21 December operational follow-up: [hosted operations evidence](BLOCK11B_OPERATIONS_EVIDENCE.md) records a real encrypted hosted logical backup, isolated restoration, 44 matching public-table row snapshots and 31 passing restored financial tests. Native Railway backups were refused on the current plan; scheduled backups, alerts and tester prerequisites remain blocked. Live deployment/source provenance was checked without redeployment or live database writes.

22 December continuation: [release and automated operations handoff](BLOCK11B_RELEASE_OPERATIONS.md) records the exact-commit CI pre-deploy gate, unprovisioned Railway Cron/R2 runner, monitoring, offline HIBP design and custom-domain cutover requirements. No deployment or invitation was authorized by these local changes.
