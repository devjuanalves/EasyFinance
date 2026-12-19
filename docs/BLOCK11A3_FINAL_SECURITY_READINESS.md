# Block 11A.3 — final security controls and staging readiness

19 December 2026 (Australia/Sydney). Started on clean `feat/backend-11a-final-security` at `aad5505`, the Block 11A.2 baseline confirmed by the owner as committed and CI-validated. No hosted CI is claimed for this working tree. No deployment, purchase, external corpus download, real email, production credential creation, Git write or developer-database operation was performed.

## Completed controls and boundaries

Existing authentication, TOTP, financial services and UI are extended, not replaced. No new table or migration is needed: all 43 application tables, five existing migrations and seed remain unchanged. The original 49 assets are protected. Changes add own-session management, an opt-in MFA policy and password-corpus freshness/operator validation. No new provider or dependency is introduced.

## Password corpus readiness

The shared creation policy retains 15–128 Unicode code points, contextual whole-value rejection, offline SHA-256 lookups and Argon2id credential storage. Registration, password change and reset share this policy. Existing login credentials remain valid; unavailable screening does not force mass resets or prevent logout.

Production new-password creation fails closed if the file, integrity pin, format, minimum distinct count or freshness declaration is missing/invalid. `PASSWORD_BLOCKLIST_REVIEWED_AT` must be a real UTC `YYYY-MM-DD`, not in the future or more than 90 days old. Freshness is checked on every request, before the cached set is reused. Cache identity includes path, digest, size, modification and change timestamps. This is an operator-reviewed declaration, not independently verified corpus freshness; changing the date without reviewing the source is prohibited by the deployment procedure.

No real production corpus is selected, downloaded or bundled. The minimum 3,000 distinct hashes and 20 MiB ceiling are structural bounds, not proof of the top eligible common passwords or sufficient breached-password coverage. Fictional regression data must never be provisioned. ASVS V6.2.4 and V6.2.12 remain failed until actual coverage is reviewed.

Operator procedure, before staging approval:

1. Appoint a corpus owner and reviewer. Record source publisher, immutable release/version, acquisition date, original digest, license/redistribution terms and permitted use. Reject unknown provenance and leaked credential collections without an appropriate legal basis. Obtain approval before acquisition.
2. Review common-password coverage against the application's 15–128-code-point policy and an appropriate compromised-password corpus. Document normalization/variant decisions, language coverage, known limitations and representative membership checks. Current lookups use the exact original UTF-8 password; hashing is not credential storage or a coverage measure.
3. In a trusted offline preparation environment, create one lowercase SHA-256 digest per line, deduplicate, and record transformation/version and source-to-output evidence. Do not place raw passwords in command arguments, logs or the repository. If the reviewed corpus exceeds the bounded format, stop and approve an indexed implementation separately; do not truncate coverage silently.
4. Mount the approved immutable file read-only under a trusted, non-writable parent. Configure `PASSWORD_BLOCKLIST_FILE`, `PASSWORD_BLOCKLIST_SHA256` and `PASSWORD_BLOCKLIST_REVIEWED_AT` in private operator configuration. Keep these out of browser/VITE configuration. A digest pin cannot defend against an attacker who controls both the file and operator environment.
5. Run `npm run operations:password-corpus` with those settings. It validates structure, integrity and freshness and emits only count/review date, explicitly `coverageApproved: false`. A successful command does not approve source quality. Exercise registration/change/reset in the intended environment using approved synthetic positive/negative examples without logging credentials.
6. Review at least monthly and after relevant source updates; refresh before the enforced 90-day deadline. Rotate the immutable file/digest/date together, restart all replicas and verify identical versions. Alert operationally before expiry. Invalid/unavailable/stale data returns generic screening-unavailable responses; existing login remains available. No automatic download or emergency weak-password fallback exists.

Unit tests exercise absent, malformed, corrupted, stale/future-dated and undersized corpus states. The operator CLI was executed with a temporary 3,000-entry fictional format fixture, stale date, wrong digest and missing file; each returned the expected status. Temporary fixture data was removed. No production coverage claim follows from these checks.

## Session management

`GET /api/v1/auth/sessions` returns only the caller's active sessions: UUID, creation, last successful activity, absolute expiration and current-session boolean. Raw tokens, hashes, user agents, IPs and other users' metadata are not returned. Idle-expired and revoked rows are excluded. The existing five-session cap and 30-minute idle deadline remain; remember-me does not bypass inactivity expiry.

`POST /api/v1/auth/sessions/revoke` accepts `scope` (`selected`, `others`, `all`), `sessionId` only for selected scope, `currentPassword` and optional `code`. The controller rejects unknown fields and invalid identifiers. Every mutation verifies the current password; enabled accounts also require a fresh TOTP or single-use recovery proof. The account row lock serializes reauthentication, proof consumption and revocation with existing login/factor/password operations. Selected-session lookup is user-scoped. A repeated selected revocation is safe and reports zero affected rows; stale callers are rejected. Failed transactions roll back consumed proofs.

Other/all revocation also invalidates outstanding password-verified MFA challenges. Successful revocation records the existing `session_revoked` audit action without sensitive metadata. This generic action does not distinguish every target/scope in the audit UI; no audit schema expansion is claimed. Revoking the current session clears its cookie and returns `signInAgain`. An independently authenticated new login may succeed after a revocation commits; this is session termination, not an account lock.

The Account security UI lists sessions and provides selected, all-other and all revocation with explicit confirmation and fresh-proof fields. Current-session revocation redirects to login. Queries are invalidated after successful changes; sensitive proof fields remain in component memory and clear after use. Existing design controls and responsive layout are reused. HTTP CSRF, authentication, ownership, concurrent revocation, stale sessions, proof reuse and audit persistence have focused coverage. Account-scoped PostgreSQL attempt limiting and existing route throttles remain in force.

## Configurable MFA enforcement

`MFA_ENFORCEMENT=off` is the default. `cohort` requires a comma-separated `MFA_REQUIRED_USER_IDS` list of immutable user UUIDs; email addresses are deliberately not identifiers. `all` covers existing and newly registered accounts. Conflicting/invalid configuration is rejected, and enabling enforcement requires valid MFA encryption configuration at startup. Partial configured key material also fails startup closed. No production policy is enabled by this change.

An unenrolled mandated user receives an enrollment-required session response and is redirected to Account security. Business services recheck the policy inside the existing user-locked authorization transaction, so financial access and onboarding remain denied with `MFA_ENROLLMENT_REQUIRED`, including sessions created before rollout. Only identity, enrollment and own-session management use the explicitly named restricted identity path. Enabled accounts still require their server-side MFA session proof regardless of policy; switching enforcement off never disables an existing factor.

Enrollment requires fresh password and code verification. Activation revokes prior sessions, provides one-time recovery codes and requires a new MFA login. Mandated users cannot remove their active factor; replacement remains available with the existing proof requirements. Password reset preserves enabled factors. Recovery is password plus saved code, not email-only bypass. TOTP remains susceptible to phishing.

Rollout procedure: first approve enrollment/recovery messaging and key custody, test synthetic accounts, select the immutable founder ID, verify all replicas use the same policy/keys, restart, and demonstrate both denied pre-enrollment financial access and successful post-enrollment access. Verify public registration/private-access restrictions independently: a cohort policy does not restrict who may register or make the service founder-only. Expand to `all` only with separate approval and support readiness. Missing keys must be repaired or restored from protected custody; do not remove factors in SQL. Users without a factor or recovery proof have no automated bypass. Any emergency policy rollback needs recorded authorization and does not bypass enabled MFA.

## Docker advisories and immutable artifacts

Both images were rebuilt with refreshed compatible Bookworm packages, then scanned with Trivy 0.77.0. The retained Block 11A.1 local image pair (the available before artifacts) and rebuilt Block 11A.3 images were scanned with the same current advisory database. No separate preserved Block 11A.2 image was available for this comparison. Raw results remain in ignored `.tmp/11a3/*-{before,after}.json`; no suppression, severity downgrade, base-distribution change or speculative library deletion was applied.

| Image     | Before                                             | After     |
| --------- | -------------------------------------------------- | --------- |
| Runtime   | 1 critical, 9 high, 104 medium, 89 low, 10 unknown | Identical |
| Migration | 1 critical, 9 high, 110 medium, 97 low, 10 unknown | Identical |

Both are local ARM64 artifacts. Runtime ID: `sha256:160440e683592efa003eb4a40e00a8ad8860148e0d0c492665aed53d9c795330`. Migration ID: `sha256:b0dc5b36392ba9e200fab8259bdca1ebf61259945aa09c24b15af6cce87fbedc`. These identify inspected local artifacts, not registry releases. The eventual hosted architecture and immutable image pair must be built, scanned and approved independently. Existing mutable base/apt inputs mean future builds may differ.

| Advisory                                                                     | Installed packages, both images            | Installed component / exposure                                                                                                   | Supported fix and disposition                                                                                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CVE-2026-91094](https://security-tracker.debian.org/tracker/CVE-2026-91094) | dpkg 1.21.23                               | `dpkg-source` absent; ordinary app does not unpack source packages. Source-package finding retained.                             | Bookworm remains vulnerable; sid 1.23.12 fixed. No compatible fix obtained. Target-component disposition requires approval.                                    |
| [CVE-2026-41992](https://security-tracker.debian.org/tracker/CVE-2026-41992) | gzip 1.12-1                                | Binary present; no application OS-gzip HTTP upload path. Operator exposure remains.                                              | Bookworm has no supported fix in this scan/tracker; trixie 1.13-1+deb13u1 is fixed. Await a supported Bookworm update or separately validated base transition. |
| [CVE-2026-54369](https://security-tracker.debian.org/tracker/CVE-2026-54369) | libacl1 2.3.1-3                            | Library present; non-root runtime does not directly invoke privileged ACL operations. This is not proof of total unreachability. | Bookworm vulnerable; upstream/sid 2.4.0 is not a compatible installed fix. Do not transplant an ABI-changing library.                                          |
| [CVE-2026-16742](https://security-tracker.debian.org/tracker/CVE-2026-16742) | libsystemd0 and libudev1 252.39-1~deb12u2  | Two findings; `systemd-homed` absent and no homed service. Libraries remain.                                                     | No Bookworm fix; newer distribution packages are not an installed patch. Component-specific review remains required.                                           |
| [CVE-2025-69720](https://security-tracker.debian.org/tracker/CVE-2025-69720) | libtinfo6, ncurses-base, ncurses-bin 6.4-4 | Three findings; `infocmp` present but not invoked by the application. Operator-input exposure remains.                           | Bookworm vulnerable; newer distribution fix requires separate compatibility review.                                                                            |
| [CVE-2026-9538](https://security-tracker.debian.org/tracker/CVE-2026-9538)   | perl-base 5.36.0-7+deb12u4                 | Perl present; importing affected `Archive::Tar` fails because module is absent.                                                  | Raw source-package finding retained; no installed Bookworm fix claimed.                                                                                        |
| [CVE-2023-45853](https://security-tracker.debian.org/tracker/CVE-2023-45853) | zlib1g 1:1.2.13.dfsg-1+deb12u1             | MiniZip executable absent. Debian states Bookworm zlib binaries do not contain the affected contrib/minizip code.                | Documented binary non-applicability, not scanner suppression. Reverify exact hosted artifact/architecture.                                                     |

Official Debian trackers were reviewed on 19 December. Nine high findings remain unaccepted release blockers. Component absence narrows applicability but is not blanket package approval. No compatible fix was obtained by rebuilding. npm audit is independent of OS-package findings.

## Key custody and recovery readiness

| Material                                                             | Implemented use / validation                                                                                                                    | Required custody and recovery                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MFA_KEY_ID`, `MFA_KEYS_JSON`                                        | Versioned AES-GCM factor/pending state; authenticated context; malformed configuration rejected at startup; unavailable decryption fails closed | Separate environment keys, restricted runtime access, old versions retained until factor replacement and backup-retention review. No mass re-encryption feature. Saved recovery codes plus password support controlled factor replacement; loss of both proof and key has no email bypass. |
| `OUTBOX_KEY_ID`, `OUTBOX_KEYS_JSON`                                  | Versioned authenticated encryption; startup configuration validation; disabled/unavailable transport never claims delivery                      | Separate from MFA keys. Retain old versions through queue validity and backup retention. Expire/cancel unrecoverable queued messages and issue fresh identity requests only through normal flows; never restore plaintext links.                                                           |
| Backup encryption key/version                                        | Authenticated encrypted streaming, integrity verification and isolated restore rehearsal                                                        | Store independently from backup files with two authorized custodians and tested recovery access. Keep old keys until associated backups expire. A lost key makes those backups unrecoverable; a compromised key requires incident review and replacement, not silent deletion.             |
| `IDENTITY_RATE_SECRET`                                               | Required API-mode random HMAC key; persistent rate-bucket identifiers                                                                           | Same secret across replicas within one environment; separate across environments. Rotation changes bucket identities, so coordinate restart and abuse-window monitoring.                                                                                                                   |
| Session tokens and password hashes                                   | CSPRNG opaque session tokens, hashes only in DB; Argon2id salted passwords                                                                      | No global session-signing key to rotate. On compromise revoke affected/all sessions through approved procedures, preserve MFA and audit; backups may restore older revocation/replay state.                                                                                                |
| Runtime/migration/worker/backup DB credentials; provider credentials | Existing role separation and fail-closed provider/config checks                                                                                 | Distinct least-privilege identities and secret-manager access, no build/VITE/Git exposure. Provider remains disabled here; no real email or secret provisioning performed.                                                                                                                 |

Rotation checklist: identify owner and affected versions; approve change; verify independent key recovery and restore test; install new and retained old versions consistently; switch current version; restart and validate synthetic enrollment/queue/backup paths; record only version IDs and evidence, never key bytes; monitor failures; retain rollback keys securely; retire a version only after all dependent live ciphertext and backup retention are accounted for. Do not infer successful rotation from a process starting.

Compromise procedure: restrict access, preserve safe audit evidence, revoke sessions/challenges as appropriate, rotate environment-specific credentials/keys, assess ciphertext disclosure and require factor replacement where warranted. A restored backup can roll back used recovery codes/TOTP state; do not admit production traffic until the separately approved restore procedure revokes restored sessions/challenges/recovery codes and establishes controlled recovery. No production restore or hosted secret manager is implemented/provisioned in this block.

## Gate reassessment

| Condition                                                                | Status         | Impact / required evidence                                                                 |
| ------------------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------ |
| Local session-management and enforced-MFA code                           | Passed         | Scoped automated and browser evidence; does not approve hosted policy                      |
| Password file integrity/freshness controls                               | Passed         | Operator CLI and fictional regression coverage                                             |
| Actual common/compromised password corpus coverage                       | Blocked        | Approved acquisition, licensing, provenance, membership/coverage and update owner          |
| Residual high image advisories                                           | Failed         | Supported remediation or explicitly approved bounded disposition for immutable target pair |
| MiniZip installed-binary applicability                                   | Passed locally | Hosted architecture/digest review remains not tested                                       |
| Production MFA cohort/rollout approval and key custody                   | Blocked        | Named owners, private provisioning, recovery and enrollment drill                          |
| Private ingress, origin restrictions, hosted HTTPS/DB TLS, proxy trust   | Not tested     | Authorized hosted verification, including direct-origin denial and certificate checks      |
| Independent backups, scheduling, monitoring/alerts and incident response | Blocked        | Hosted adapter/custody, remote retention, restore/alert drills and operational ownership   |
| Hosted CI for this change                                                | Not tested     | Review, authorized commit/push and actual workflow execution                               |
| Independent security/privacy/support review                              | Blocked        | Required review and remediation evidence before external beta                              |
| OAuth/federated identity controls                                        | Not applicable | No OAuth/SSO integration introduced; reassess if added                                     |

**Gate A: blocked** — private synthetic staging still needs explicit approval, corpus decision, image disposition, verified private ingress/TLS, key custody, operational owners and immutable artifacts. **Gate B: blocked** — additionally requires founder access enforcement, real-data backup/monitoring/recovery evidence and risk approval. **Gate C: blocked** — additionally requires independent assessment, privacy/legal/support readiness and broader account recovery/abuse policy. Local tests approve none of these deployments.

## Validation

Final local results, 19 December 2026:

| Suite                              |  Passed | Failed / skipped |
| ---------------------------------- | ------: | ---------------- |
| Vitest (24 files)                  |     305 | 0 / 0            |
| Live API/security                  |     227 | 0 / 0            |
| PostgreSQL integrity               |      31 | 0 / 0            |
| Restored-copy integrity            |      31 | 0 / 0            |
| Offline database                   |      14 | 0 / 0            |
| Backup/monitoring/operations       |      35 | 0 / 0            |
| Infrastructure                     |       9 | 0 / 0            |
| Demo Playwright                    |      50 | 0 / 0            |
| Real-API Playwright                |      24 | 0 / 0            |
| HTTPS production browser workflows |       2 | 0 / 0            |
| Isolated-target guard              |       1 | 0 / 0            |
| **Total cases/workflows**          | **729** | **0 / 0**        |

Focused browser reruns are included in the complete suites, not added twice. The corpus CLI separately returned expected results for four checks: valid fictional 3,000-entry input, stale review date, wrong integrity digest and missing file. These checks do not validate a production corpus.

Both production frontend builds and bundle checks, ESLint, Prettier, backend syntax, Prisma validation/generation, five-migration status, API lifecycle/health, Git whitespace and preservation checks passed. npm audit reported zero known npm vulnerabilities; container OS findings remain as documented above. Both Docker images built successfully, with runtime/non-root/read-only operation, health 200, readiness 503 without a database, invalid production configuration rejection and graceful shutdown validated. Live API coverage also checks database availability. No image was published.

Live database tests used only the verified disposable cluster at `127.0.0.1:55435`, database `easyfinance_test_disposable_ci`. The encrypted rehearsal created separate fictional source/restore databases and verified 43 application tables, row hashes, constraints, triggers and encrypted MFA/outbox data, followed by 31 restored-copy integrity tests. Legacy 39-table manifest compatibility remains covered by operations tests. Evidence is under ignored `.tmp/backup-rehearsal-7c75b2b8116f/`. The isolated cluster was stopped gracefully after validation; the developer database was not accessed or modified.

All 49 authoritative assets and ten protected database foundation files matched preservation checks. The complete Prisma directory, including all five existing migrations and seed, is unchanged from HEAD. No dependency lockfile or financial-domain schema change was required.

Desktop 1440×900 and mobile 390×844 passed demo/API regressions. The four new session/enforced-MFA browser workflows are included in the 24 API cases. Safe post-action screenshots under ignored `test-results/block11a3-layouts/` were inspected for readable controls, wrapping, navigation and scrolling; browser assertions check horizontal overflow. No MFA secret, QR code or recovery code is included in these captures. This is functional responsive review, not pixel-perfect approval or real-device testing.

Ignored `.tmp/11a3/` logs retain execution evidence. Initial sandbox socket failures, a missing PostgreSQL binary-path configuration and browser fixture synchronization/input corrections were resolved before the complete successful runs. No assertions were removed or weakened. Final documentation-only edits were followed by formatting, whitespace and preservation checks.

ASVS L2 evidence now records **22 verified, 161 partially verified, 4 failed, 12 not tested and 54 not applicable** across 253 requirements. Session inventory/revocation evidence advanced; production corpus coverage, hosted MFA rollout and other operational approval remain unresolved. This is internal scoped evidence, not independent certification.

Hosted CI, actual production corpus provisioning, target-host networking/TLS, secret custody and deployment acceptance were not executed. Gates A/B/C remain blocked. All changes remain uncommitted for review.
