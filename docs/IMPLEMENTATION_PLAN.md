# Implementation plan

| Block                        | Scope                                                                   | Entry/exit expectations                                                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Project Foundation       | Monorepo, preserved references, tooling, health endpoint, documentation | Install, lint, format, tests and build verified; no functional screens                                                                                         |
| 1 — Authentication           | F01–F04                                                                 | Completed frontend-only mock flow, validation and browser tests; onboarding visual approval pending. Schema and real auth explicitly deferred by Block 1 scope |
| 2 — AI Home & Dashboard      | F05–F06                                                                 | Completed sample-data F05–F06; shared calculations and responsive tests; mobile dashboard visual approval pending                                              |
| 3 — Income & Invoices        | F07–F11                                                                 | Completed F07–F11 frontend; reviewed decimal totals, shared-ledger payments and responsive browser tests                                                       |
| 4 — Expenses                 | F12–F15                                                                 | Completed F12–F15 session frontend; CSV review, duplicate decisions, exact splits, transfer/exclusion safeguards and category rules validated                  |
| 5 — Investments              | F16–F18                                                                 | Completed F16–F18 session frontend; precise positions, movements, dated valuations and history corrections validated                                           |
| 6 — Settings & Collaboration | F19–F21                                                                 | Completed F19–F21 session frontend; scoped roles, profile, reviewed automations and notifications validated                                                    |
| 7 — Integration & QA         | Cross-module                                                            | Completed frontend audit; 42 responsive targets, financial/security/accessibility review and backend-readiness assessment; no migrations or deployment         |

Resolve database design in a separately reviewed schema implementation step before persistence-dependent features. Expand shared components from approved references; do not implement all screens ahead of their blocks. Block 1 frontend implementation is complete. Block 2 frontend implementation is complete with deterministic data; production integration and missing mobile design approval remain pending. Block 3 frontend implementation is complete with session-only invoices, clients and payment allocation; production delivery, persistence and scheduling remain deferred. Real authentication and database work require separate scope approval.

Block 4 frontend validation is complete: 103 Vitest and 26 Playwright tests pass, with all eight desktop/mobile targets inspected. PDF/OCR, production banking, persistence and authorization remain deferred. See EXPENSES.md and design/BLOCK4_VISUAL_REVIEW.md. Block 5 was subsequently authorized and completed.

Block 5 frontend validation is complete: 144 Vitest and 34 Playwright tests pass, including prior regressions. Six desktop/mobile targets were inspected. See INVESTMENTS.md and design/BLOCK5_VISUAL_REVIEW.md for financial rules, references and limits. Block 6 was subsequently authorized and completed.

Block 6 frontend validation is complete: 196 Vitest and 42 Playwright tests pass, with all six desktop/mobile targets inspected. All 21 functional frontend screens are implemented. Production integration, final design approval and broader QA are separate. See SETTINGS_COLLABORATION.md and design/BLOCK6_VISUAL_REVIEW.md. Stop before Block 7.

## Block 7 completion

See [frontend audit](FRONTEND_AUDIT.md), [42-target visual audit](design/BLOCK7_VISUAL_AUDIT.md) and [backend readiness](FRONTEND_BACKEND_READINESS.md). Targeted fixes preserve the existing modules and design system. Production contracts/schema decisions and final visual approval remain pending. Stop before Block 8; no database or production integration work was performed.

## Block 8 — PostgreSQL/Prisma persistence foundation

Authorized after Block 7. The existing 34-model schema, versioned migration, guarded seed and tests are prepared without replacing frontend services. See [database architecture](DATABASE_ARCHITECTURE.md), [setup and results](DATABASE_SETUP.md) and [future API mapping](DATABASE_FRONTEND_MAPPING.md). Prisma/offline validation is distinct from live PostgreSQL validation. Live PostgreSQL 18.7 migration application, seed reruns and all 31 integrity tests passed, including allocation races on independent connections. Production service authorization, deployment roles and performance validation remain required. No production API work or Block 9 has started.

## Block 9A — real backend and first persistent slice

Implemented real identity/session services, database membership authorization, scoped financial account/transaction reads and versioned manual ledger writes, plus authenticated Expense Overview. React API mode is separate from the preserved demo services. The 34-model schema and initial migration are unchanged. See [integration evidence and limits](BLOCK9A_INTEGRATION.md). Production security/deployment remains unapproved; stop before Block 9B domains.

### Block 9B.1 persistence slice

Income, invoices, clients and receipt allocation use existing models and the Block 9A security/data boundary. F07–F11 are connected in API mode; remaining demonstration modules are unchanged. Refer to BLOCK9B1_INVOICES_PAYMENTS.md for completion evidence and explicitly deferred delivery, corrections and recurring workflows. Block 9B.2 is not started.

## Block 9B.2 — 20 November 2026

Block 9B.2 CSV persistence and reviewed reconciliation extend existing contracts only. See BLOCK9B2_IMPORT_RECONCILIATION.md. Stop before Block 9B.3.

## Block 9B.3 — 23 November 2026

F16–F18 now use authenticated persistent InvestmentAccount, Investment, InvestmentMovement, InvestmentValuation and ActivityLog operations in API mode. Existing screens, charts and demo mode are preserved. Shared weighted-average calculations, dated valuation signatures, versioned corrections and idempotent transactional commands retain cash-ledger separation. No schema migration was required. See [Block 9B.3 implementation and verification](BLOCK9B3_INVESTMENTS.md) for executed checks, permissions, visual evidence and limits. Home/Dashboard remain separate demonstrations; Block 9B.4 has not started.

## Block 9B.4 delivery boundary

F19 Settings, F20 Sharing and F21 Automations now persist through authenticated APIs. Completed: profile/workspace preferences, invitation preparation/acceptance/revocation, protected membership changes, alert/reminder configuration and own notification preferences. Preserve the current configuration-only execution boundary; real scheduling, recurring invoice templates, delivery and notification producers need separate authorization/design. Regression evidence and remaining production dependencies: [Block 9B.4](BLOCK9B4_COLLABORATION_AUTOMATIONS.md). Block 9B.5 has not started.

## Block 9B.5 audit disposition

The system integration audit is documented in [BLOCK9B5_INTEGRATION_AUDIT.md](BLOCK9B5_INTEGRATION_AUDIT.md). Scope is validation and the minimal client-income attribution correction, not a new product module. Follow-up priorities require separate authorization: real Home/Dashboard reporting contracts; category/rule persistence; verified identity/recovery and production operations; bounded pagination/aggregation; explicit portfolio/cash and corrective financial workflows. Automation execution remains deferred.

## Block 10A completion — 26 November 2026

Implemented the read-only report adapter and category management against existing authorized services/tables, preserving demo screens. Cross-module receipt/import/investment reporting, date/currency/category scope, category races, revocation and refresh workflows are validated. See [executed validation and limitations](BLOCK10A_DASHBOARD_CATEGORIES.md). Historical balance trends, AI, rule execution and production deployment remain out of scope. Further work requires a separately authorized block; Block 10B has not begun.

## Block 10B quality automation

The existing quality commands are now wired into separate static/build, demo-browser and ephemeral database/API jobs. Added preservation, build-content, lifecycle, syntax and bounded infrastructure checks; corrected fixture-clock/server-readiness hazards without changing product behavior. See [local evidence and remaining hosted validation](BLOCK10B_CI_QUALITY.md). The next block requires separate authorization; no production rollout is included.

## Block 10C delivery boundary

Security review and local operational hardening only: compatible dependency remediation, fail-closed audit gate, readiness/logging/configuration checks and a native fictional backup/restore rehearsal. Preserve existing recovery-unavailable behavior pending a reviewed account audit/verification lifecycle and authorized delivery integration. Production secrets/proxy/TLS, distributed throttling, monitoring and backup objectives remain future work requiring separate authorization. See [Block 10C evidence](BLOCK10C_SECURITY_OPERATIONS.md).

## Block 10D identity extension

Block 10D adds password-reset and email-verification proof lifecycles, account security events, shared database throttling and supporting React forms. Real email delivery remains explicitly unavailable; only isolated in-process test transports are supported. The original 34-table foundation is preserved with three additive identity tables. API startup now requires the server-only `IDENTITY_RATE_SECRET`; fresh CI bootstrap generates it. See [Block 10D identity security](BLOCK10D_IDENTITY_SECURITY.md) for contracts, migration/grants, security boundaries, validation results and production blockers. Prior block reports are historical results, not evidence for this block.

## Block 10E — durable identity notification outbox

Block 10E adds one encrypted PostgreSQL outbox (38 application tables), atomic identity proof scheduling, bounded leased processing, retry/idempotency semantics, a restricted worker role and explicit expiry/retention maintenance. Real email remains disabled; only injected test transports are supported. Existing identity routes remain unchanged and queued acknowledgments do not claim delivery. No developer-database migration or external provider was enabled. See [Block 10E email delivery](BLOCK10E_EMAIL_DELIVERY.md) for configuration, lifecycle, security limitations, preservation and exact local validation results.

## Block 10F — provider-independent Resend integration

The encrypted outbox now supports a disabled-by-default Resend adapter, immutable message snapshots, shared conservative quota reservations and signed raw-body delivery events. One additive provider-budget table brings the total to 39 application tables; historical migrations and the developer database are preserved. No real emails or provider configuration were enabled. See [Block 10F integration](BLOCK10F_RESEND_INTEGRATION.md) for activation prerequisites, API/webhook contracts, limits, migration/grants, exact local checks and remaining production blockers.

## Block 10G — hosting preparation

Prepared same-origin API/static hosting, strict hosted configuration and verified-TLS database contracts, a separately activated worker loop, and non-deploying container/HTTPS checks. No provider was purchased, no public deployment or email activated, and no developer database modified. See [infrastructure readiness](BLOCK10G_INFRASTRUCTURE_READINESS.md) for pricing assumptions, release/recovery runbooks, exact validation and remaining gates. Runtime and migration container validation passed locally; hosted CI and production infrastructure are not claimed. Local commit authorized after final staged review; push and deployment remain unauthorized.

## Block 10H — completed local gates, external activation pending

Encrypted backup/recovery, retention and monitoring preparation is locally validated with 653 passing cases/workflows. The three CI jobs now include offline operations tests and an isolated encrypted restore rehearsal. See [acceptance evidence and activation checklist](BLOCK10H_BACKUP_MONITORING_RECOVERY.md). Independent storage, real alerts, schedules, hosted CI, measured RPO/RTO and approved production resources remain external gates. Block 10I is not started or authorized.

## Block 10I — internal security and performance assessment

16 December 2026: see [the assessment and validation report](BLOCK10I_SECURITY_PERFORMANCE.md). Added bounded isolated adversarial/performance checks and a 293-requirement ASVS 5.0.0 evidence inventory. Fixed signed webhook event-type validation and synchronized the browser close test with the existing mutation guard. No financial/schema or design changes. Local evidence is not independent certification or production approval; MFA/password/session and hosted operational gaps remain explicit release concerns. CI retains three jobs and adds local-pattern SAST, target guards and a small financial performance smoke. No commit, deployment or Block 10J work is authorized.

## Block 10J — final acceptance

See [the acceptance report and release-blocker register](BLOCK10J_FINAL_ACCEPTANCE.md) for the current V1 API/demo scope, logout/relogin and PostgreSQL reconciliation, desktop/mobile evidence, corrected 253-requirement ASVS inventory, and exact validation results. Changes are limited to acceptance coverage, browser-runner isolation, truthful Expenses copy and documentation. Founder-only deployment and external-user release remain blocked by explicit security/hosted operational gates; no risks were accepted, services provisioned, real emails sent or developer database modified. Hosted CI for this block is pending. No commit or Block 11 work is authorized.

## Block 11A — release planning complete, deployment not approved

The [release gate report](BLOCK11A_RELEASE_GATE_READINESS.md) separates synthetic staging (A), founder real data (B) and external beta (C). All remain blocked. Next authorized decisions: code review/hosted CI; residual-image disposition; complete password/session/MFA design; approve identity-aware private access, secret custody, independent encrypted recovery and monitoring. Only separately authorized provisioning can produce the missing hosted evidence. Block 11B is not started.

## Block 11A.2 — scoped MFA

Implement the complete optional TOTP lifecycle using additive user-owned persistence, fresh reauthentication, replay protection and recovery codes. Validation and release-policy limitations are tracked in [MFA implementation](BLOCK11A2_MFA_IMPLEMENTATION.md). No automatic enrollment, production release or subsequent block is authorized.

## Block 11A.3 — review before staging

Complete scoped session revocation, mandatory-MFA rollout controls, corpus operator validation, Docker disposition and key/recovery runbooks. Preserve all 43 tables and prior integrations. Remaining separately approved work is corpus provisioning/coverage, immutable hosted-image review, private access/TLS, key custody and independent recovery/monitoring evidence. Gates A/B/C stay blocked; no Block 11B work is authorized. See [readiness evidence](BLOCK11A3_FINAL_SECURITY_READINESS.md).
