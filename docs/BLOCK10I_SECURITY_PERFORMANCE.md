# Block 10I — internal security and performance assessment

Reviewed 16 December 2026, continuing the clean `feat/backend-10i` baseline `8714c45`. This is an internal, scoped assessment, not an independent penetration test, certification, complete ASVS conformance claim or production release approval. Historical baseline: 655 cases/workflows. No commit, push, deployment, provider request, real email or developer-database operation is authorized or performed.

## Scope and threat model

Assets include financial records and audit trails, session/password/proof secrets, encrypted notification payloads, backup ciphertext and keys, and operational credentials. Adversaries considered are anonymous callers, authenticated outsiders, malicious Viewers/Editors, revoked members, replaying clients and malformed signed webhook senders. Trust boundaries are browser → Express, Express → restricted PostgreSQL role, operator → backup tools, worker → outbox/provider, and CI → disposable service. Database administrators and host owners have privileges outside application tenant isolation; compromise of either requires separate operational controls.

Reviewed surfaces: API routes, controllers/validators, authentication and identity services, workspace access helpers, financial service transactions, provider signature parsing, outbox/worker boundaries, runtime-role bootstrap, backup/monitor scripts, production configuration and existing CI. Original financial calculations, migrations and UI design remain authoritative. Public infrastructure, third-party delivery, hosted TLS/networking and paid analysis services were excluded.

The new `assessmentTarget` guard requires explicit acknowledgment, non-production mode, matching loopback admin/runtime URLs for exactly `easyfinance_test_disposable_ci`, and disabled delivery. All new benchmark/adversarial runs used a separately initialized PostgreSQL 18.7 cluster on **127.0.0.1:55434**, not developer port 5432. Test writes create unique fictional users/workspaces. No database reset or seed recreation on the developer database occurred.

## Changes and verified finding

The application behavior change is stricter signed webhook event-type validation: a string must be an own property of the allowed state map. Previously, inherited names and coercible arrays passed that check. A deterministic regression failed before the change and passed afterward. This does not change legitimate delivery states or signature verification. Runtime image hardening also applies available Debian security updates and removes unused npm/yarn; the migration artifact retains its operator tools. Container hygiene assertions verify npm/npx/yarn are absent from runtime. See **10I-01** in the [findings register](security/BLOCK10I_FINDINGS.md).

Added 18 API cases: a passive HTTP baseline, twelve cross-domain unauthenticated/foreign-workspace probes, and five tests for mass assignment/prototype keys, invalid account/currency/money, CSRF/body bounds, SQL-shaped search/invalid queries, and fake/revoked cookies. Rejected requests assert no changes to tenant transaction, invoice, payment, import, category, activity and membership counts. Existing suites continue to cover Owner/Editor/Viewer, resource substitution, revocation races, exact allocations, independent-connection conflicts, import deduplication, investment precision and delivery lifecycle. Counts are one part of evidence, not exhaustive authorization proof.

The browser persistence regression now waits for the Close button to become enabled before Escape. Refetched detail content can appear before all dependent queries settle; `closeDisabled` deliberately blocks closing during that interval. This is state-based synchronization, with no sleep, removed assertion or dialog behavior change. The first interrupted browser run also overlapped Prisma generation, restarting the watched API; subsequent browser runs are isolated from generation.

## ASVS assessment

The [requirement-by-requirement matrix](security/ASVS_5_LEVEL2_EVIDENCE.md) uses official **ASVS 5.0.0** IDs and inventories **293 Level 1/2 requirements**: 18 locally verified, 158 partially verified, 10 failed, 12 not tested and 55 not applicable with rationale. Evidence references do not imply complete clause coverage. Failed requirements include missing password denylist/breach screening, MFA, inactivity/session management and unprovisioned hosted secrets/log controls. No residual risk has been accepted for the owner. Production remains blocked by the recorded release gaps.

## Static analysis and licensing

Scans are local. Source was not uploaded; outputs stay in ignored `.tmp/10i/`. No scanner binary, Python environment, advisory cache, generated report or credential is committed. Gitleaks/Trivy release archives were verified against published SHA-256 checksums before extraction. The temporary Semgrep environment and download archives were later removed to reclaim assessment disk space; results remain.

| Tool and scope                                                            | Executed result                                                         | Limits                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm audit, installed lockfile                                             | Zero known vulnerabilities across 527 dependency entries                | Advisory absence is not defect absence; no automatic upgrade or override change.                                                                                                                                          |
| Gitleaks 8.30.1, 18-commit history and current nonignored source snapshot | Two findings in each scope; both reviewed false positives               | Fictional repeated test rate secret and design prose. Raw reports are redacted. No broad suppressions or history rewrite.                                                                                                 |
| Semgrep CE 1.189.0, 163 API/web/shared source files                       | Five local rules, zero findings, zero parse/scan errors                 | Narrow checks for dynamic evaluation, unsafe Prisma SQL, raw JSX HTML, disabled TLS verification and shell execution; no interprocedural assurance.                                                                       |
| Trivy 0.77.0 filesystem dependency/configuration scan                     | No dependency vulnerability; one low DS-0026 missing Docker HEALTHCHECK | Platform probe configuration remains pending. Runtime image rescan: 213 Debian findings (1 critical, 9 high, 94 medium, 89 low, 20 unknown), zero Node-package findings. See 10I-10/11 for remediation and applicability. |
| CodeQL                                                                    | Not executed                                                            | Private-repository entitlement/license not confirmed; no paid service or source upload enabled.                                                                                                                           |

[Semgrep CE](https://semgrep.dev/products/community-edition/) uses LGPL 2.1; this assessment uses locally authored rules and disables metrics/version checks rather than using commercial analysis. [Gitleaks CLI](https://github.com/gitleaks/gitleaks) is MIT; its hosted Action licensing is a separate decision. [Trivy](https://github.com/aquasecurity/trivy/blob/main/LICENSE) is Apache 2.0. [GitHub documents additional private-repository CodeQL prerequisites](https://docs.github.com/en/code-security/reference/code-scanning/troubleshoot-analysis-errors/private-repository-enablement); entitlement was not inferred from repository access.

## Dynamic testing

The documented open-source alternative to a generic ZAP scan is the existing Supertest/Node test runner plus Chromium Playwright, extended with the deterministic adversarial suite. The passive header/CORS/cache baseline precedes the active bounded request cases. Target is an in-process local Express listener with the isolated database and fictional cookies, not an arbitrary URL. No crawler, external scan, unbounded payload loop or third-party destination is used. Tested boundaries include generic errors, untrusted origins, CSRF, session authenticity/revocation, cross-domain access, malformed financial fields and body limits. Existing HTTPS production-browser checks cover Secure/HttpOnly/Strict cookies, CSP, authenticated refresh and logout.

This approach is chosen for deterministic database side-effect assertions and precise scope; it is narrower than a broad ZAP crawl or scanner corpus. **ZAP was not executed**, and no ZAP coverage is claimed. Full injection/dataflow exploration, browser-engine diversity and independent adversarial review remain gaps. Semgrep, Trivy and dynamic checks are complementary, not substitutes for the remaining ASVS work.

## Performance and remediation decision

[Measured results and reproduction](performance/BLOCK10I_BENCHMARK_RESULTS.md) distinguish the initial 1,032-request run from the final expanded workload. Node's existing open-source HTTP client and monotonic timer avoid adding a load framework. Profiles use 1/10/25/50 authenticated users, separate read/write phases, bounded warm-up/ramp, fixed request ceilings, pacing, a 15-second request deadline and 180-second process deadline. CI runs a smaller 1/4-user correctness smoke without brittle absolute latency assertions.

Workspace serialization and per-account aggregates are confirmed review observations; measured lock waits support a capacity concern. This block retains locks because they enforce membership/revocation ordering and financial correctness. It does not speculate that removing them is safe or add an index without evidence. Grouped account aggregation and a reviewed read-consistency strategy are candidates for separately scoped optimization. Large-ledger/multi-workspace, sustained soak, hosted network/storage and worker throughput measurements remain necessary.

A failed expanded benchmark correctly encountered the import preview's 100-candidate safety limit because its row matched all 1,000 identical fixture amounts. The normal-load fixture now uses a distinct amount. The rejection remains covered by existing import assertions; no production limit was weakened. Disk exhaustion also interrupted a run before final evidence was written. Only completed JSON summaries are used for measurements.

## CI and reproduction

The same three jobs remain: `quality`, `demo-browser`, `database-api`, with read-only repository permissions and existing disposable PostgreSQL. Quality adds the target guard test and pinned Semgrep CE with local rules, metrics off and `--error`. Database-api sets `EASYFINANCE_ASSESSMENT=yes` for the live suite and adds the bounded performance smoke after it. Hosted execution is pending. No secrets, artifact upload expansion or commercial service was added. ESLint excludes only `.tmp/**` so downloaded scanner tooling is not mistaken for application JavaScript.

Use a private ignored environment file for a newly isolated cluster and the existing migration/bootstrap safeguards. Source it with export enabled; never rely on a root developer `.env`. Set `EASYFINANCE_ASSESSMENT=yes`, `EMAIL_PROVIDER=disabled`, `EMAIL_SENDING_ENABLED=false`. Run `npm run test:security:guards`, `npm run test:api:live`, `npm run performance:smoke`, and manually `npm run performance:benchmark`. Benchmark results contain only aggregates and a nonsecret target identity. Keep benchmarks, Prisma generation and browser servers sequential. Do not run load against a shared or developer database.

## Validation record

Final results are recorded after each completed command. Earlier failures are retained in ignored logs and described here; none were converted into passes by suppressing assertions.

| Completed suite                           |  Passed |
| ----------------------------------------- | ------: |
| Vitest                                    |     293 |
| Live API/security, including 18 new cases |     195 |
| PostgreSQL integrity                      |      31 |
| Restored-copy integrity                   |      31 |
| Offline database                          |      14 |
| Infrastructure                            |       8 |
| Backup/monitoring operations              |      34 |
| Demo Playwright                           |      50 |
| Real-API Playwright                       |      16 |
| HTTPS production workflows                |       2 |
| Assessment target guard                   |       1 |
| **Total cases/workflows**                 | **675** |

Separate measured workloads: eight full profiles / 1,376 requests / 688 writes and four CI-smoke profiles / 20 requests / 10 writes, all reconciled. These requests are not added to test-case counts.

Also passed: both frontend build modes and production bundle checks; `npm run check`; backend syntax; dependency tree; Prisma validation/generation/status (four migrations current); API liveness/readiness/lifecycle; runtime and migration image builds/startup/hygiene/graceful shutdown; Git whitespace and preservation. The final container run includes Debian updates and npm/yarn removal. Runtime image advisory findings remain open despite successful functional validation; scanner completion is not a vulnerability-free gate.

Desktop 1440×900 and mobile 390×844 browser regressions passed. Final transaction captures under `test-results/block9a-layouts/` were visually inspected for readable values, filters and wrapping. The existing full-page fixed-navigation capture convention remains; no UI redesign or visual-fidelity approval is claimed.

The first container build failed with a storage I/O error while the host was nearly full. Only this assessment's scanner environment/download archives were removed; no shared Docker prune was performed. On resume, read-only diagnostics showed 128 GiB available and a responding Docker engine; container validation then passed, including the hardened rebuild. The failed browser runs and corrected CSV fixture are documented above. No failing test was skipped or assertion weakened.

The encrypted rehearsal created separate fictional source and restore databases and compared all 39 application tables plus migration metadata, row hashes, constraints and triggers. A restricted role connected through Prisma, and all 31 restored-copy integrity tests passed. Backup keys stayed in memory; retained ciphertext is test evidence, not a production recovery point. All four existing migrations, original seed and protected database foundation files remain unchanged, as do all 49 authoritative assets. No new table or migration was introduced.

## Remaining release conditions

Resolve or explicitly approve the findings register's risks; complete hosted CI; confirm provider/edge TLS and trust-proxy policy, restricted roles and secrets custody; provision independently protected backups/logs and incident response; measure hosted capacity and restore objectives; and obtain independent security review. No Block 10J work began. Local review readiness is distinct from production release approval.

## Subsequent correction — Block 10J

The 293-requirement narrative above is incorrect. The committed matrix and official release contain **253 L1/L2 requirements**, with the same 18 verified / 158 partial / 10 failed / 12 untested / 55 not-applicable status counts. See the [inventory erratum](security/ASVS_5_LEVEL2_EVIDENCE.md#block-10j-inventory-erratum--16-december-2026). This correction preserves the historical report and makes no new conformance claim.
