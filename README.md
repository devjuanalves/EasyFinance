# EasyFinance

EasyFinance implements 21 responsive V1 screens with explicit demo and authenticated local API modes. Express/Prisma persistence covers the established financial and workspace workflows, including real Home/Dashboard reports and category management. AI, live banking, market feeds and background automation remain unavailable. This is a locally validated development application, not a production deployment. See [current CI and quality controls](docs/BLOCK10B_CI_QUALITY.md) and the dated block reports for supported boundaries.

## Stack and requirements

JavaScript ESM/JSX, React, Vite, Tailwind CSS, React Router, TanStack Query, Node.js, Express, PostgreSQL and Prisma. npm workspaces, ESLint, Prettier, Vitest, Supertest and GitHub Actions support development. Use Node **24.19.0** (`.nvmrc`) and npm **11**. Exact dependency versions are pinned in workspace manifests and `package-lock.json`. PostgreSQL 18 is required for API-mode integration tests, but not ordinary lint/unit/demo checks. Playwright tests all 21 frontend screens and cross-module workflows at desktop and mobile sizes.

## Repository

```text
apps/web/                 React SPA and original-logo runtime copy
apps/api/                 Express REST API and Supertest tests
packages/shared/          Browser-safe API contracts
database/prisma/          34-model schema, reviewed migration and fictional seed
docs/blueprint/           Original Draw.io and PDF
docs/design/              Frame index, design system, brand and SVG references
docs/architecture/        Architecture and database review
.github/workflows/ci.yml  Automated checks
```

Source subdirectories are introduced as functionality requires them; see [architecture](docs/architecture/ARCHITECTURE.md) for planned component and backend boundaries. Original OS metadata remains ignored in the former reference directories; no original files were deleted.

## Install and run

```sh
nvm use
npm install
cp .env.example .env
npm run dev
```

After the initial install, use `npm ci` for reproducible installation from the lockfile. `npm run dev` starts both processes and stops the other if either exits. Open <http://localhost:5173>. Unauthenticated sessions open Login. Sign in with `alex@example.com` / `EasyFinanceDemo!`, or complete a simulated registration and onboarding. The successful destination is the Home assistant; Dashboard is available through navigation. The development foundation remains at `/development`. Refreshing ends the demo session.

Separate terminals are also supported:

```sh
npm run dev:web
npm run dev:api
```

API: <http://localhost:3001/api/health>. Expected JSON: `{"status":"ok","service":"easyfinance-api"}`. The listener binds loopback. Health is database-independent liveness.

## Configuration

Both apps read the repository-root `.env` from explicit paths, so workspace commands behave consistently. Defaults work without this file.

| Variable     | Scope                  | Default/purpose                                         |
| ------------ | ---------------------- | ------------------------------------------------------- |
| NODE_ENV     | Server                 | development; test/production also accepted              |
| API_PORT     | Server                 | 3001                                                    |
| WEB_ORIGIN   | Server                 | http://localhost:5173; exact allowed browser origin     |
| VITE_API_URL | Public browser bundle  | http://localhost:3001; API origin, no trailing API path |
| DATABASE_URL | Private server tooling | Private migration/test PostgreSQL connection            |

Never place credentials in `VITE_*`: Vite embeds them in browser code. Restart development processes after environment changes. Configure public values at build time for production. Keep `.env` ignored; `.env.example` contains placeholders only. If changing the web port, update the Vite config and matching WEB_ORIGIN. Do not use 127.0.0.1 in the browser unless WEB_ORIGIN is adjusted to match.

## Checks

```sh
npm run build
npm run lint
npm run test
npm run format:check
npm run check
```

`npm run format` formats code/documentation while excluding original assets. `npm run test:watch` runs interactive tests. `npm run preview --workspace @easyfinance/web` serves the built SPA locally. Run `npx playwright install chromium` once, then `npm run test:e2e` for browser tests. They start and stop both development servers and capture layouts under ignored `test-results/auth-layouts/` and block-specific directories. Use localhost, matching the configured CORS origin. CI runs `npm ci`, `npm run check`, installs Chromium and runs the browser suite; it requires neither database credentials nor external providers.

## Sources and next steps

- [Draw.io blueprint](docs/blueprint/EasyFinance_V1_Blueprint_Complete.drawio) and [PDF](docs/blueprint/EasyFinance_V1_Blueprint_Completo.pdf).
- [Figma export index](docs/design/FRAME_INDEX.md): all original filenames, desktop/mobile mappings and gaps. Figma source URLs were not supplied.
- [Design system](docs/design/DESIGN_SYSTEM.md) and [preservation manifest](docs/design/ASSET_MANIFEST.json).
- [21-screen inventory](docs/SCREEN_INVENTORY.md), [implementation plan](docs/IMPLEMENTATION_PLAN.md), [progress and validation](docs/PROGRESS.md).
- [Database workflow](database/README.md) and [database conflicts](docs/architecture/DATABASE.md).

Block 1 is implemented as a frontend demo; see [authentication behavior and limitations](docs/AUTHENTICATION.md). Blocks 2–6 are also implemented as session-only frontend demonstrations; see [Settings & Collaboration](docs/SETTINGS_COLLABORATION.md). All 21 functional screens are implemented. **Block 7 — Integration & QA** is documented in the [frontend audit](docs/FRONTEND_AUDIT.md); production readiness is not claimed. Onboarding visual approval and the original font remain pending. Schema and real authentication are separate future work.

## Review and commit (manual)

Block 1 changes are on `feat/authentication`. Nothing was staged, committed or pushed by this implementation task. Review `git status --short` and `git diff` before staging the files you intend to include.

Suggested commit message: `feat: implement responsive mock authentication and onboarding`.

## Mock authentication boundary

Vite development enables the mock automatically. Production builds disable it by default; the forms explain this. To deliberately exercise a local production preview, set `VITE_AUTH_MODE=mock` at build time. This public flag is not a security control and must never be mistaken for production authentication. The mock creates no persistent records, stores no submitted passwords, and sends no emails. Do not enter real personal information. See [demo scenarios](docs/AUTHENTICATION.md).

## Home and Dashboard

See [Block 2 behavior and calculation conventions](docs/HOME_DASHBOARD.md) and [visual review](docs/design/BLOCK2_VISUAL_REVIEW.md). Both screens share one fictional ledger and session-scoped filters. No external AI or financial integrations are active.

## Income & Invoices demonstration

F07–F11 provide invoice editing/preview, client management, partial payments, reviewed bank matches and recurring draft preparation. All financial views share one session ledger; reload resets changes. See [behavior and financial rules](docs/INCOME_INVOICES.md) and [ten-layout visual review](docs/design/BLOCK3_VISUAL_REVIEW.md). PDF uses the browser print dialog; email and recurring jobs are not live integrations.

## PostgreSQL/Prisma foundation (Block 8)

The 34-model persistence structure, reviewed versioned migration and guarded fictional seed are in `database/`; existing frontend services remain unchanged. Run `npm run db:validate`, `npm run db:generate` and `npm run db:test:offline` for checks without a database. See [database setup](docs/DATABASE_SETUP.md) for the explicit disposable-database safeguards, live validation results and migration commands. The migration, seed reruns and 31 live database tests passed on disposable local PostgreSQL 18.7; no production financial API is implemented.

## Backend foundation (Block 9A)

`npm run dev` retains the labeled demo. `npm run dev:api-mode` uses real local authentication and persistent Accounts/Transactions/Expense Overview with the restricted `API_DATABASE_URL` configured in ignored `.env`. Register a fictional development identity, sign in, complete onboarding and open Expenses. Other financial modules remain explicit in-memory demos; they do not share persistent balances yet. No bank/email/OAuth integration or production deployment is included.

See [backend architecture](docs/BACKEND_ARCHITECTURE.md), [API contracts](docs/API_CONTRACTS.md), [authentication](docs/AUTHENTICATION_BACKEND.md) and [integration/test commands](docs/BLOCK9A_INTEGRATION.md). Run `npm run test:api:live` only against the acknowledged disposable target. `npm run test:e2e:api` exercises real browser persistence separately from the unchanged demo browser suite. Keep both local servers stopped before switching test modes.

Block 9B.1 extends API mode to Income, Invoices, Clients and recorded receipts. Issuing a document does not receive cash or send email. See [invoice/payment persistence](docs/BLOCK9B1_INVOICES_PAYMENTS.md) for runtime grants, contracts, exact calculations and validation; demo mode remains available.

Block 9B.2 persistent CSV import and reconciliation: [behavior, validation and limitations](docs/BLOCK9B2_IMPORT_RECONCILIATION.md).

## Continuous integration — Block 10B

GitHub Actions separates quality/build gates, demo browsers and ephemeral PostgreSQL/API browsers. It uses the lockfile, exact project Node version, restricted runtime grants, bounded jobs and safe failure artifacts. Hosted execution is not yet verified; local replay results and open dependency advisories are in [the CI runbook](docs/BLOCK10B_CI_QUALITY.md). No production secrets or deployment are required. Use `npm run ci:preservation`, `npm run ci:infrastructure` and `npm run ci:backend-check` alongside existing checks. The runbook documents fresh isolated database setup and safe local test commands. Never run CI bootstrap against an existing developer database.

## Security and operations — Block 10C

See [the security/operations report](docs/BLOCK10C_SECURITY_OPERATIONS.md) for dependency patches, authentication review, the unavailable recovery/verification boundary, database readiness and the fictional backup/restore runbook. `/api/health` is liveness; `/api/ready` checks database availability. Production deployment remains blocked and unauthorized. The CI dependency audit now fails on reported advisories.

## Block 10D identity extension

Block 10D adds password-reset and email-verification proof lifecycles, account security events, shared database throttling and supporting React forms. Real email delivery remains explicitly unavailable; only isolated in-process test transports are supported. The original 34-table foundation is preserved with three additive identity tables. API startup now requires the server-only `IDENTITY_RATE_SECRET`; fresh CI bootstrap generates it. See [Block 10D identity security](docs/BLOCK10D_IDENTITY_SECURITY.md) for contracts, migration/grants, security boundaries, validation results and production blockers. Prior block reports are historical results, not evidence for this block.

## Block 10E — durable identity notification outbox

Block 10E adds one encrypted PostgreSQL outbox (38 application tables), atomic identity proof scheduling, bounded leased processing, retry/idempotency semantics, a restricted worker role and explicit expiry/retention maintenance. Real email remains disabled; only injected test transports are supported. Existing identity routes remain unchanged and queued acknowledgments do not claim delivery. No developer-database migration or external provider was enabled. See [Block 10E email delivery](docs/BLOCK10E_EMAIL_DELIVERY.md) for configuration, lifecycle, security limitations, preservation and exact local validation results.

## Block 10F — provider-independent Resend integration

The encrypted outbox now supports a disabled-by-default Resend adapter, immutable message snapshots, shared conservative quota reservations and signed raw-body delivery events. One additive provider-budget table brings the total to 39 application tables; historical migrations and the developer database are preserved. No real emails or provider configuration were enabled. See [Block 10F integration](docs/BLOCK10F_RESEND_INTEGRATION.md) for activation prerequisites, API/webhook contracts, limits, migration/grants, exact local checks and remaining production blockers.

## Block 10G — hosting preparation

Prepared same-origin API/static hosting, strict hosted configuration and verified-TLS database contracts, a separately activated worker loop, and non-deploying container/HTTPS checks. No provider was purchased, no public deployment or email activated, and no developer database modified. See [infrastructure readiness](docs/BLOCK10G_INFRASTRUCTURE_READINESS.md) for pricing assumptions, release/recovery runbooks, exact validation and remaining gates. Runtime and migration container validation passed locally; hosted CI and production infrastructure are not claimed. Local commit authorized after final staged review; push and deployment remain unauthorized.

## Block 10H — backup and recovery preparation

[Backup, monitoring and recovery](docs/BLOCK10H_BACKUP_MONITORING_RECOVERY.md) documents the encrypted PostgreSQL 18 rehearsal, retention, diagnostics, alert suppression, recovery runbooks and current Railway cost assumptions. `npm run test:operations` runs the offline safeguards. `npm run operations:rehearse` requires an explicitly acknowledged fresh disposable cluster; it must not target the developer database. All remote storage, schedules and external alerts remain disabled. Local validation totals 653 cases/workflows; hosted CI and production activation are pending.

## Block 10I — internal security and performance assessment

16 December 2026: see [the assessment and validation report](docs/BLOCK10I_SECURITY_PERFORMANCE.md). Added bounded isolated adversarial/performance checks and a 293-requirement ASVS 5.0.0 evidence inventory. Fixed signed webhook event-type validation and synchronized the browser close test with the existing mutation guard. No financial/schema or design changes. Local evidence is not independent certification or production approval; MFA/password/session and hosted operational gaps remain explicit release concerns. CI retains three jobs and adds local-pattern SAST, target guards and a small financial performance smoke. No commit, deployment or Block 10J work is authorized.

## Block 10J — final acceptance

See [the acceptance report and release-blocker register](docs/BLOCK10J_FINAL_ACCEPTANCE.md) for the current V1 API/demo scope, logout/relogin and PostgreSQL reconciliation, desktop/mobile evidence, corrected 253-requirement ASVS inventory, and exact validation results. Changes are limited to acceptance coverage, browser-runner isolation, truthful Expenses copy and documentation. Founder-only deployment and external-user release remain blocked by explicit security/hosted operational gates; no risks were accepted, services provisioned, real emails sent or developer database modified. Hosted CI for this block is pending. No commit or Block 11 work is authorized.

## Block 11A — release gates

See [release readiness](docs/BLOCK11A_RELEASE_GATE_READINESS.md) for scoped Vite/migration-image fixes, 678 local passing cases/workflows, current advisory evidence and Railway staging planning. Synthetic staging, founder-only use and external beta remain blocked pending their explicit security/operational approvals. No deployment or hosted CI for this change is claimed.

## Block 11A.2 — authenticator MFA

[The MFA implementation report](docs/BLOCK11A2_MFA_IMPLEMENTATION.md) records TOTP enrollment, pending login challenges, recovery codes, server-side session assurance and the additive 43-table foundation. Existing financial screens and demo mode are preserved. Production MFA policy, key custody, recovery operations, reviewed password corpus and other release gates remain pending; local verification does not approve deployment.

## Block 11A.3 — final security readiness

[The readiness report](docs/BLOCK11A3_FINAL_SECURITY_READINESS.md) documents own-session inventory/revocation, configurable mandatory MFA (off by default), offline password-corpus freshness validation and `npm run operations:password-corpus`. Actual corpus provisioning, key custody, image findings and hosted release gates remain unresolved; local validation does not authorize staging or production deployment.

### Railway closed beta

[Block 11B deployment evidence](docs/BLOCK11B_CLOSED_BETA.md) records the separate hosted beta, private PostgreSQL and explicit invitation blockers. Registration remains closed; support/privacy contacts and the [password corpus candidate](docs/BLOCK11B_PASSWORD_CORPUS_REVIEW.md) are not approved. No real financial data or email delivery is authorized.
