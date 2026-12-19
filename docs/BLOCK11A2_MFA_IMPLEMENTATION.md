# Block 11A.2 — TOTP MFA implementation

Started 18 December 2026; final review 19 December 2026 (Australia/Sydney). Started on clean `feat/backend-11a-mfa` at `1d4e461` (Block 11A.1). Final local evidence is recorded below; no hosted CI, certification or release approval is claimed.

## Architecture and lifecycle

The existing authentication service now branches after successful password verification under the existing user row lock. Accounts without an active factor retain their current login. Accounts with an active factor receive only a random 256-bit, five-minute challenge; no authenticated session or user payload is returned. The browser holds this challenge only in component memory. A refresh abandons it. The server stores its purpose-prefixed hash, credential fingerprint, factor generation, attempt count and expiry. Only `/auth/mfa/complete` consumes it and creates a session after factor proof. Unknown writable fields, including client assurance flags, are rejected.

Session creation was extracted into one repository helper, preserving replacement-session revocation, five-session maximum and absolute expiry. The existing persisted 30-minute idle timeout remains. A separate session-proof record binds an MFA-authenticated session to its owner and current factor generation. Every active-session check rejects an enabled account without matching server-side proof, including legacy sessions. Financial services retain their under-lock authorization recheck.

Enrollment requires the current password, verified at the operation, rather than a long-lived client assertion of recent authentication. A random 160-bit secret is generated per enrollment. A pending enrollment is bound to that authenticated session, expires after ten minutes and cannot overwrite a live pending enrollment. The secret, provisioning URI and local QR image are returned only at creation. Status never returns secrets. Activation requires the password again and a valid code for the pending secret. Generating a QR does not enable MFA. Cancelling clears only the caller session's pending enrollment; abandoned enrollments can be replaced after expiry.

Replacing an active authenticator additionally consumes a current authenticator/recovery proof before starting enrollment. The old authenticator remains active until the new one is verified. Activation increments the factor generation, replaces recovery codes and revokes every session and pending login challenge. Factor removal requires current password plus current factor/recovery proof, invalidates recovery material and revokes all sessions. Recovery regeneration has the same dual-proof requirement and revokes sessions. These operations are atomic with audit events.

## TOTP, encryption and keys

OTPAuth 9.6.0 implements the standard algorithm; QRCode 1.5.4 encodes provisioning locally with no third-party service. Configuration is SHA-1 HMAC, six digits, 30-second steps, 160-bit random secrets and a bounded previous/current/next-step window. Tests include RFC 6238 vectors. Submitted values are compared using Node's constant-time buffer comparison across the complete window. Only server time is used. An accepted step must be strictly greater than the persisted last accepted step. Accepting a future-window step can temporarily reject an earlier displayed code; wait for the next step, rather than widening the window. TOTP is not phishing-resistant.

`MFA_KEY_ID` selects the current version in `MFA_KEYS_JSON`, an externally supplied mapping from version identifiers to 32-byte hexadecimal AES keys. Use a separate secret-manager mount/environment injection; never reuse outbox keys or put keys in VITE, Git, PostgreSQL or logs. AES-256-GCM uses a fresh random 96-bit nonce and authenticated factor-id/purpose/key-version binding. Pending and active ciphertexts cannot be interchanged. Missing, unknown or malformed keys fail closed for enrollment/TOTP operations with a generic error; no plaintext or default-key fallback exists. Existing recovery codes remain usable without decrypting a factor, by design.

For key rotation, supply old and new key versions, select the new current key, and retain old versions until all corresponding factors have been securely replaced and backup-retention obligations addressed. This block does not silently mass-reencrypt secrets or discard old keys. Losing a key requires the user's saved recovery proof and password to replace/remove their factor; there is no administrator/email bypass. Keep encryption keys in independently protected custody alongside the documented disaster-recovery plan, never inside the database backup itself. Random nonce collision probability is negligible at application scale, not a promise of global deterministic uniqueness.

## Recovery, rate limits and failure behavior

Ten independent 128-bit recovery codes are generated on activation or regeneration. Only user-bound SHA-256 hashes are persisted; high entropy makes a password KDF unnecessary for these random values. Plaintext is returned once and held only in React memory. The UI requires confirmation that codes were saved before continuing. Losing that response requires authenticating with the authenticator and regenerating; plaintext is never recovered from storage.

Successful code consumption, TOTP replay-state advancement and session creation share the user-locked transaction. Concurrent API connections cannot both consume a recovery code or step. A failed login proof commits its attempt increment and a safe audit event before returning a generic rejection. Challenges allow at most five failures. Persistent per-account MFA buckets allow twenty attempts/management operations per fifteen minutes across processes, in addition to the existing route/IP/identity throttles. Failure does not reset these buckets; unknown challenge tokens cannot identify a user. Lock contention and conservative lockouts remain operational monitoring considerations.

Password reset changes the password and revokes sessions but does not remove MFA. Pending challenges bind the password hash and email, so reset/password change/email change invalidates earlier challenges. Email verification does not create sessions. Protected password/email changes still require the current password and an MFA-assured session when the factor is enabled. Public neutral recovery responses and disabled transport behavior are unchanged.

Lost-device procedure: sign in using password plus one saved recovery code; replace the authenticator using another recovery code and fresh password, then verify the new authenticator and save the replacement recovery set. Users with neither a working authenticator nor recovery code cannot recover through email alone. A future independently reviewed identity-proofing/support policy is required before any manual recovery is offered. Backup restoration can roll replay/consumption state backwards: before restoring production traffic, revoke restored sessions/challenges and recovery codes, require controlled recovery/rotation, and ensure time synchronization. This is a release runbook requirement, not an automated production restore feature.

Audit actions record enrollment, activation, rotation, disabling, recovery regeneration/consumption, successful verification and rejected challenge proof. Neither raw codes, QR data, keys nor request bodies are logged. Auth responses retain no-store and no-referrer behavior. Browser tests disable traces/video and mask secrets in screenshots. A compromised browser, host or authenticator remains outside TOTP's protection.

## Database and API

The forward-only `202612180001_mfa` migration adds four tables, bringing the application total from **39 to 43**:

- `mfa_factors`: unique user ownership, encrypted active/pending secrets, generation and replay step.
- `mfa_challenges`: unique hashed challenges, ownership, attempt bounds, credential/factor binding and validity.
- `mfa_recovery_codes`: user-bound unique code hashes and atomic use markers.
- `mfa_session_proofs`: session/owner composite FK and factor generation.

It adds a composite identity index to existing sessions and extends the account-security event CHECK vocabulary. Previous migrations, original schema files, original seed and financial constraints remain byte-for-byte protected. SQL enforces FKs because existing Prisma user models are preserved. Runtime grants are explicit SELECT/INSERT/UPDATE for the first three tables and SELECT/INSERT for session proofs. Workers receive no MFA grants; runtime receives no DDL or blanket privileges. Deploy the migration before the new API. No developer database migration is authorized or performed.

| Method and path                        | Behavior                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| `POST /api/v1/auth/login`              | Existing login, or password-verified pending challenge                         |
| `POST /api/v1/auth/mfa/complete`       | Challenge + authenticator/recovery code; establishes cookie only on success    |
| `GET /api/v1/auth/mfa`                 | Authenticated enabled/pending/key-availability state and unused recovery count |
| `POST /api/v1/auth/mfa/enroll`         | Fresh password; existing factor/recovery proof required for replacement        |
| `POST /api/v1/auth/mfa/activate`       | Fresh password and pending-secret TOTP                                         |
| `POST /api/v1/auth/mfa/cancel`         | Cancel caller-session pending enrollment                                       |
| `POST /api/v1/auth/mfa/recovery-codes` | Fresh password + factor/recovery proof; rotate recovery set                    |
| `POST /api/v1/auth/mfa/disable`        | Fresh password + factor/recovery proof; remove factor                          |

All mutation routes enforce existing JSON/origin CSRF controls and reject unknown fields. Pending challenges cannot pass authentication middleware. Management inputs use `currentPassword` and optional/required `code` as appropriate; completion uses `challenge` and `code`. Codes contain no client timestamp. Successful security changes return `signInAgain`; activation/regeneration return the one-time recovery set. Errors are generic and never include encryption internals.

Backup manifests explicitly support known 39- and 43-table baselines; new artifacts default to 43. Restore verifies the authenticated manifest's exact table count. Unknown counts are rejected. The rehearsal now includes encrypted fictional MFA state and checks decryption after restoring, as well as all existing row hashes, constraints, financial tests and outbox checks. No previous backup or developer data is reset. Legacy 39-table manifest compatibility is regression-tested, including rejection of unknown baselines; this block did not rerun a separate end-to-end restore of an archived 39-table artifact. The executed fresh-database restore uses the current 43-table schema.

## Rollout and remaining gates

Implementation, key provisioning/enrollment availability and mandatory-account policy are separate. No account is automatically enrolled or mandated. Existing non-MFA users remain compatible, but enabled accounts have no password-only fallback even when keys are unavailable. Approve the production cohort/mandatory policy and test enrollment/recovery before granting production access. Missing key configuration disables enrollment; it does not mean the production security gate is met.

Gates A/B/C remain blocked: mandatory MFA policy, reviewed production password corpus, session inventory/revoke-all UX, image-advisory disposition, independent assessment, private access/TLS, key custody, monitored operational recovery and hosted CI remain outstanding. TOTP and local tests do not establish certification, phishing resistance or production approval. No deployment, real email, commit, push or Block 11B work is performed.

## Verification

Final executed results (19 December 2026):

| Suite                                          |  Passed | Failed / skipped |
| ---------------------------------------------- | ------: | ---------------- |
| Vitest (23 files; includes six MFA unit cases) |     303 | 0 / 0            |
| Live API/security (includes fifteen MFA cases) |     219 | 0 / 0            |
| PostgreSQL financial integrity                 |      31 | 0 / 0            |
| Restored-copy integrity                        |      31 | 0 / 0            |
| Offline database                               |      14 | 0 / 0            |
| Backup/monitoring/operations                   |      35 | 0 / 0            |
| Infrastructure                                 |       9 | 0 / 0            |
| Demo Playwright                                |      50 | 0 / 0            |
| API Playwright (10 desktop + 10 mobile)        |      20 | 0 / 0            |
| HTTPS production browser workflows             |       2 | 0 / 0            |
| Isolated-target guard                          |       1 | 0 / 0            |
| **Total cases/workflows**                      | **715** | **0 / 0**        |

The focused MFA browser run is included in the complete browser suite and is not counted twice. Initial interrupted/failed runs are not counted as final passes. Evidence is retained in ignored `.tmp/11a2/` logs. The final API browser run occurred after source changes and Prisma generation finished.

Both production builds and production-bundle checks passed; React development markers and the server-secret sentinel were absent. `npm run check` passed ESLint, Prettier, Vitest and build. Backend syntax, Prisma validation/generation, five-migration status, API lifecycle/health, npm audit (zero known npm vulnerabilities), Git whitespace and preservation checks passed. Final documentation formatting was checked separately. Non-fatal browser logs include the existing router-history warning and pg query-concurrency deprecation; these are not test failures, but no claim of warning-free execution is made.

Both Docker images built and passed runtime/migration validation, non-root hygiene, static serving, health 200, readiness 503 without a database, invalid production configuration rejection and graceful shutdown. API integration covers readiness with/without database availability. No image was published. Hosted CI, provider/network/TLS validation and production deployment were not executed.

Live database work used only `127.0.0.1:55435/easyfinance_test_disposable_ci`; the isolated cluster was stopped gracefully after validation. Read-only catalog checks confirmed 43 application tables, MFA constraints and eleven explicit MFA runtime grants. `easyfinance_9a_app` has no superuser, CREATEDB, CREATEROLE or BYPASSRLS attributes. All 49 authoritative assets and ten protected database foundation files match their hashes. The original 39 tables, applied migrations and seed are preserved; only the reviewed fifth additive MFA migration changes schema.

The encrypted rehearsal created distinct fictional source/restore databases and verified all row hashes, constraint counts, restored encrypted MFA payload decryption and 31 restored financial integrity cases. Evidence: `.tmp/backup-rehearsal-dcc6d1b89109/`. Legacy 39-table compatibility has the scoped coverage described above, not a claimed new archived-backup restore.

Desktop 1440×900 and mobile 390×844 passed the complete API/demo workflows. Final masked enrollment and recovery captures under `test-results/block11a2-layouts/` were visually inspected for wrapping, readable controls and natural scrolling. Browser assertions cover document overflow and relevant errors. QR/manual secrets, codes and recovery lists are masked; no real-device or new pixel-perfect approval is claimed.

Technical references: [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.html), [OTPAuth](https://github.com/hectorm/otpauth), [OWASP MFA guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), [NIST authenticator requirements](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/). These guide the scoped implementation; no complete conformance claim is made.

## Review disposition and changed-file scope

The session-owner recheck in `repositories/access.js` also rejects an inconsistent server actor/session pairing; its regression is included in the final live suite. No MFA implementation was restarted. Source remained frozen for the final browser rerun. Earlier runs found a backup guard still assuming 39 tables, an ambiguous enrollment test label, and a browser/API source-restart overlap; these were corrected or rerun, without weakening assertions.

Changes are limited to authentication controllers/services/repositories, the TOTP/encryption utility, Login and Account security integration, four additive models and their new migration, explicit grants, backup baseline compatibility, related tests/dependencies and documentation. CI retains the existing three jobs; API browser setup supplies ephemeral fictional MFA keys. No hosted workflow execution is claimed. Existing migration and seed files remain untouched.

ASVS L2 inventory: **21 verified, 161 partially verified, 5 failed, 12 not tested and 54 not applicable**, totaling 253. MFA evidence advances only the clauses supported by local implementation/tests. Mandatory rollout, account recovery operations and hosted assurance remain incomplete. The prior nine high-severity Debian findings remain unaccepted release blockers; this block validates container behavior but does not claim a new Trivy scan or advisory remediation. npm audit is a separate npm-package check.
