# Block 9A authentication

18 November 2026. Real authentication is available only in explicit local API mode. Existing development mock authentication remains a separately labeled demonstration and never authorizes database operations.

## Passwords and registration

Node 24's native asynchronous `crypto.argon2` runs Argon2id with 19,456 KiB memory, two passes, parallelism one, 16 random salt bytes and a 32-byte result. PHC-style encoded hashes retain algorithm/version/parameters/salt. Verification uses constant-time digest comparison; an unknown or disabled identity still performs derivation. At most four derivations run simultaneously in a process. Passwords are 12–128 characters, without arbitrary composition rules. No plaintext password, token or hash is returned/logged.

The parameters follow the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html); the implementation uses the [Node 24 Argon2 API](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback), available in the installed Node 24.19.0. Review runtime API stability and parameter benchmarking when upgrading or deploying; no new password package or dependency was added.

Email is normalized to lowercase/trimmed. Registration returns the same neutral 200 response for new/existing email, performs password hashing in either case and does not create a session. The UI proceeds to sign-in. Login failure is generic. Email ownership is **not verified** in this local slice; do not expose registration publicly without the deployment controls below. Tests create fictional `example.test` identities with development-only credentials; the original disabled Block 8 seed remains unchanged.

## Sessions

Login creates 32 cryptographically random bytes encoded as hex. Only SHA-256(token) is persisted in `auth_sessions`. Browser delivery uses `ef_session`, HttpOnly, SameSite=Strict, Path=/api/v1, no Domain. Secure is mandatory in production configuration; HTTP development explicitly omits it. Remember-me sets a seven-day cookie/server lifetime. Otherwise the cookie is browser-session scoped and server expiration is twelve hours. Browser session restoration does not extend server expiration. There is no local/session storage token. Query caches are cleared when the real session ends or cannot be validated.

Current-user requests validate session expiration, revocation and active user status. Mutating or reading protected domains rechecks session validity in the operation transaction. Login issues a fresh token rather than accepting a caller token. Logout revokes the current session and clears its cookie; replay is unauthorized. Authenticated password change locks the user, verifies the current password, changes the hash and revokes **all** sessions in one transaction. The browser returns to login. A separate sessions-management screen is not implemented; revocation is available through logout/password change and the persisted session model.

## Browser defenses

All versioned mutation routes, including register/login, require exact configured Origin, JSON Content-Type and `X-EasyFinance-CSRF: 1`. The custom header forces cross-origin preflight; credentialed CORS grants only `WEB_ORIGIN`. SameSite=Strict adds defense in depth. Vite proxies `/api` to the local API so cookies are same-origin. No permissive Origin fallback, wildcard credentials or token in URL is used. Trust proxy remains off; production proxy hop/IP policy needs explicit review. GET requests do not mutate domain data.

Auth attempts share a 60-per-IP / 15-minute limit and 10-per-normalized-email / 15-minute limit (register/login/recovery); email keys are hashed, maps bounded to 10,000 live entries and expired entries removed. Password change uses the IP limiter. Capacity and limit errors return 429 with retry guidance. This process-local limiter is not a distributed defense and does not survive restart. Tests verify limits and clock-driven expiry without sleeps.

Errors use safe code/message/request-ID envelopes. Credential/SQL details never appear in client errors or application error logs. Unique conflicts, authorization, validation, data unavailability and unexpected errors are mapped centrally. Development health remains available independently of database readiness.

## Unavailable identity features

Recovery returns an explicit 503 `RECOVERY_UNAVAILABLE` and states that no email was sent; no reset credential/token is exposed. Google/Apple remain unavailable. No fictitious delivery, email verification, MFA, production terms acceptance, security-device history or password breach screening is claimed. Local development account consent remains a development acknowledgment. The profile dialog in API mode includes a real password-change form; other Settings controls remain labeled demonstration operations.

Before deployment: verify email/invitation ownership, recovery-token delivery and replay controls, TLS/secure cookie routing, content security policy, CSRF/CORS/proxy assumptions, distributed throttling, password/hash upgrade policy, MFA, security notifications, secret/session rotation and deletion/retention policies. Passing local tests is not production-security certification.

## Block 9B.4 invitation and membership review

Existing opaque session/CSRF/role mechanisms protect all collaboration endpoints. Invitations use 256-bit random tokens with SHA-256 hashes, seven-day expiry, normalized-email binding, single-use acceptance, workspace serialization and atomic audit. Pending invites confer no access; accepted-token replay cannot reactivate revoked membership. Only Owners manage invitations/members/shared automation settings; Owner removal is protected. Token handoff is explicitly local and displayed once, never sent as claimed email. Verified email ownership and production distributed abuse controls remain unresolved. No automation executes under a revoked identity because no execution endpoint or worker exists. See BLOCK9B4_COLLABORATION_AUTOMATIONS.md for tests and limits.

## Block 10C security review

Opaque sessions, Argon2id, strict cookies, CSRF and server-side membership checks are preserved. Authentication outcome logs now use a fixed action/status/request-ID allowlist, without account identifiers or credentials. Proxy trust is explicitly disabled. Recovery still returns the same unavailable response for known/unknown accounts and generates no token; no email provider or verification lifecycle was added. Existing reset-token fields alone do not establish a safe delivered and durably audited recovery flow. See [Block 10C](BLOCK10C_SECURITY_OPERATIONS.md) for lifecycle requirements, tested boundaries and production blockers.

## Block 10D identity extension

Block 10D adds password-reset and email-verification proof lifecycles, account security events, shared database throttling and supporting React forms. Real email delivery remains explicitly unavailable; only isolated in-process test transports are supported. The original 34-table foundation is preserved with three additive identity tables. API startup now requires the server-only `IDENTITY_RATE_SECRET`; fresh CI bootstrap generates it. See [Block 10D identity security](BLOCK10D_IDENTITY_SECURITY.md) for contracts, migration/grants, security boundaries, validation results and production blockers. Prior block reports are historical results, not evidence for this block.

## Block 10E — durable identity notification outbox

Block 10E adds one encrypted PostgreSQL outbox (38 application tables), atomic identity proof scheduling, bounded leased processing, retry/idempotency semantics, a restricted worker role and explicit expiry/retention maintenance. Real email remains disabled; only injected test transports are supported. Existing identity routes remain unchanged and queued acknowledgments do not claim delivery. No developer-database migration or external provider was enabled. See [Block 10E email delivery](BLOCK10E_EMAIL_DELIVERY.md) for configuration, lifecycle, security limitations, preservation and exact local validation results.

## Block 10F — provider-independent Resend integration

The encrypted outbox now supports a disabled-by-default Resend adapter, immutable message snapshots, shared conservative quota reservations and signed raw-body delivery events. One additive provider-budget table brings the total to 39 application tables; historical migrations and the developer database are preserved. No real emails or provider configuration were enabled. See [Block 10F integration](BLOCK10F_RESEND_INTEGRATION.md) for activation prerequisites, API/webhook contracts, limits, migration/grants, exact local checks and remaining production blockers.

## Block 11A.1 policy update

New credentials require 15–128 Unicode code points and contextual screening. Production password creation fails closed without a verified operator-mounted offline corpus; existing credentials retain login compatibility. Sessions expire after 30 minutes of inactivity without extending absolute expiry, retain at most five parallel sessions, and replacement login revokes the supplied same-user session. See [configuration, tests and remaining gaps](BLOCK11A1_SECURITY_HARDENING.md). No complete MFA or session-inventory UI is claimed.

## Block 11A.2 — MFA

Login now returns a pending challenge for enabled accounts; no authenticated session exists until factor/recovery proof. Management uses fresh password proof, encryption keys and atomic user locking. See [MFA implementation and rollout](BLOCK11A2_MFA_IMPLEMENTATION.md). Existing password reset preserves MFA. The mandatory-production MFA policy remains pending.

## Block 11A.3 — remaining local controls

Own-session inventory/revocation now requires fresh password and, for enabled accounts, fresh MFA proof. `MFA_ENFORCEMENT=off|cohort|all` defaults off; cohort uses immutable UUIDs in `MFA_REQUIRED_USER_IDS`. Mandated unenrolled accounts retain only identity/enrollment/session management; business services check under the user lock. Configured invalid MFA keys or mandatory policy without keys fail startup. Production password screening additionally requires a valid `PASSWORD_BLOCKLIST_REVIEWED_AT` within 90 days; the operator CLI validates structure, never corpus coverage. No actual corpus is provisioned. [The Block 11A.3 report](BLOCK11A3_FINAL_SECURITY_READINESS.md) defines rollout, corpus and key recovery procedures.
