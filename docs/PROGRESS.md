# Progress

Current block: **Block 10I — internal security and performance assessment**. See [the current report](BLOCK10I_SECURITY_PERFORMANCE.md); prior entries are historical.

## Completed

- Audited the original directory before restructuring: 40 Figma frame SVGs, six logos, one palette, one Draw.io file, one PDF and three OS metadata files. No source, package manifests or application configuration existed.
- Created an independent Git repository on main. The enclosing home-directory repository was not modified.
- Preserved all 52 original files byte-for-byte, with original/current paths and SHA-256 in the asset manifest. Organised 49 authoritative assets; ignored OS metadata stays in place. One small intentional logo copy supports application imports.
- Created the three JavaScript ESM workspaces, minimal React placeholder, Express health route, environment validation, error handling, local CORS, CSS color tokens, quality tools and GitHub Actions CI.
- Indexed all 21 planned screens, documented architecture and database conflicts, and established permanent agent rules and roadmap.
- Installed exact dependencies with a root lockfile. See DEPENDENCIES.md for actual versions.

## Validation — 4 November 2026, Australia/Sydney

- Dependency installation: passed. Clean `npm ci` tested; package-lock resolves the workspace packages.
- Frontend/backend development: root `npm run dev` started Vite and Node watch processes. Frontend returned HTTP 200 with its Vite entry; API returned HTTP 200 with exactly `{"status":"ok","service":"easyfinance-api"}`. CORS returned the configured origin. Both processes were stopped after verification.
- Production build: passed.
- ESLint: passed.
- Vitest/Supertest: all six tests passed (health contract, local/arbitrary CORS origins, JSON 404, malformed JSON and environment validation).
- Prettier check: passed. Original SVG/Draw.io/PDF assets excluded from formatting.
- Asset verification: all 52 original hashes match; no byte-identical frame duplicates; runtime logo copy matches its source.
- Git: main, no commits, no staged/tracked files and no remotes. Ignore checks cover local environments, node_modules, build output and OS metadata. No secrets are tracked; a targeted common credential-pattern scan of text sources found no matches. The environment example contains placeholders only.
- First sandbox test attempt could not bind localhost (EPERM); rerun with local socket access passed. This was an execution restriction, not a test failure in application behavior.
- CI configuration exists but no remote GitHub Actions execution was triggered. Browser end-to-end flows are deferred until functional screens exist.

## Known issues and pending decisions

- Missing F04 onboarding desktop/mobile and F06 mobile dashboard exports. Aside.svg is preserved as an unclassified standalone navigation reference. F08 combined list/overview and F09/F17 creation-state coverage need review.
- Font identity, final component tokens, responsive breakpoints and some component states are unconfirmed. Placeholder styling is not an approved design.
- Blueprint page 42 conflicts with the detailed 34-table dictionary; resolve before schema implementation. PostgreSQL server major, hosting, providers, storage and backup policies remain open.
- Final npm audit reports six moderate development-tool findings; production-only audit reports zero. The remaining minimatch dependency chain has no supported npm fix; no cross-major dependency overrides were forced. Recheck before CI processes untrusted repositories. High-severity Prisma transitive findings were resolved by using 7.10.1.
- This machine's npm policy reports unapproved install scripts for Prisma engines/CLI and optional fsevents. Installation, checks and dev servers succeed without them. No Prisma client or database connection was generated/tested; review engine installation when the schema block begins.
- Prisma schema, migrations, production authentication and financial operations remain deliberately unimplemented. Block 1 adds only frontend mock authentication and browser tests.

## First commit readiness

Ready for manual review and initial commit with the above documented limitations. Nothing has been staged, committed or pushed. Use the README commands after review.

## Block 1 — 4 November 2026 (Australia/Sydney)

Completed Login, Sign Up, Forgot Password and four-step Onboarding; shared responsive layout and controls; deterministic in-memory service; guest/completed/onboarding route guards; sign-out; protected original Home placeholder. All required input, loading, failure, confirmation and step-navigation behavior is implemented. Official source files remain unchanged.

Validation: 28 Vitest/component/service/API tests passed; four Playwright tests passed across 1440×900 and 390×844. Eight screenshots captured and visually inspected. Browser checks found no horizontal overflow, missing images or page/console errors. Frontend/API servers started through Playwright; Home reported API ok. Build, ESLint and Prettier checks passed. Test infrastructure fixes included workspace plugin resolution, jsdom dialog shims, unambiguous selectors and using localhost to match API CORS.

Remaining limitations: exact font unavailable; onboarding reference pair missing and visuals provisional; no real accounts/sessions, OAuth, emails, reset tokens, invitations, permissions or persistence. The remember-me option does not survive reload. Production builds disable the mock unless explicitly opted in at build time. Six existing moderate development-tool advisories remain from Block 0; dependency additions did not require replacing the established framework stack.

Git: clean working tree at start on existing `feat/authentication`; user changes were not overwritten. Changes remain unstaged and uncommitted. No push or remote operation performed. Suggested manual commit: `feat: implement responsive mock authentication and onboarding`.

See AUTHENTICATION.md for demo credentials/scenarios and design/BLOCK1_VISUAL_REVIEW.md for source mapping, deliberate differences and screenshot locations. The original Block 0 validation record above is historical; its no-commit and no-screen statements describe the end of that block, not the current repository.

## Block 2 — 6 November 2026 (Australia/Sydney)

Implemented F05 Home assistant/history and F06 Dashboard with shared authenticated navigation, responsive mobile history drawer and bottom navigation, session-only chat state, attachment selection, truthful future-feature dialogs, consistent financial fixture and calculation helpers, filters, charts, insights, reviews, recent transactions and loading/empty/partial/error states. No dependencies, backend financial endpoints, persistence, AI service or schema were added.

Validation: `npm run check` passed (lint, format, 37 unit/component/API tests, build); dependency tree verified. Browser and visual results are detailed in design/BLOCK2_VISUAL_REVIEW.md. Calculation tests cover cents reconciliation, transfers, currency/participant/workspace isolation, invalid dates, incomplete data, zero denominators and assistant/Dashboard consistency. Initial API tests required local socket permission; browser tests found and resolved nested-dialog event bubbling and selector label issues. Empty expense totals were normalized to positive zero.

Preservation: all 49 authoritative assets match SHA-256 manifests; Block 1 visual review and auth implementation files unchanged. Existing uncommitted work preserved, with only auth test destination assertions updated for the new Home. Current branch remains `feat/authentication`; nothing staged, committed, pushed, merged or switched. See HOME_DASHBOARD.md for usage, formulas and integration boundaries.

Block 2 final browser result: all eight Playwright tests passed (four desktop, four mobile), including existing authentication flows. Screenshots and viewport captures were inspected. Final registry audit: four moderate development-tool findings in the ESLint/minimatch chain; zero high or critical findings. The suggested ESLint fix is a cross-major downgrade, so no dependency changes were made. This supersedes the historical six-moderate count for the current audit only.

## Block 3 — 7 November 2026 (Australia/Sydney)

Completed F07 Income Overview, F08 Invoice List, F09 Create/Edit Invoice, F10 Details & Payments and F11 Clients & Employers inside the existing shell. Added one session financial store, decimal invoice math, lifecycle-aware commands, client snapshots, partial/full payments, explicit bank-match review, CSV export, invoice preview/print, recipient preparation and recurring draft review. Home and Dashboard now consume the same mutable ledger. Invoice issuance never creates received income; linking an existing transaction never creates a second receipt.

Validation: `npm run check` passes (ESLint, Prettier, 67 unit/component/service/API tests, production build). All 18 Playwright tests pass, including eight prior auth/Home/Dashboard flows. Ten principal layouts and matching viewport captures were inspected at 1440×900 and 390×844; document overflow, missing-image and browser-error checks pass. API health is ok. Dependency tree and all 49 authoritative asset hashes verified. No dependencies, database schema, backend financial API or external integrations added.

Design: all five desktop/mobile SVG pairs were available and inspected. Combined F08 and create/edit F09 exports require interpretation; exact font and unexported interaction states remain provisional. See design/BLOCK3_VISUAL_REVIEW.md and INCOME_INVOICES.md for sources, calculations, screenshots and limits. PDF uses browser print; email is preparation only; recurrence is manual review, not a background job.

Preservation: existing dirty work on `feat/authentication` retained. Authentication source, prior visual reviews and dependency lockfile unchanged from the start of Block 3. Nothing staged, committed, pushed, merged, reset or switched. Block 3 ends here; later modules and production integrations need separate authorization.

## Block 4 — 11 November 2026 (Australia/Sydney)

Completed F12 Expense Overview, F13 Statement Import & Review, F14 Transactions & Details and F15 Categories & Rules within the existing shell. CSV parsing, explicit duplicate review, exact-cent splits, exclusion/restoration, transfer review, source/audit preservation and deterministic category rules use the same session ledger as Home, Dashboard and Income. Invoice-linked receipts retain allocation protections. No dependencies, production services or database changes were added.

Resumed final validation without restarting implementation. The initial dialog open-prop guard was insufficient before a parent update committed; a synchronous per-opening close-request guard now prevents duplicate notifications, and Escape follows controlled closure. Six dialog regression tests and the previously failing mobile close/search workflow pass without arbitrary waits.

Validation: `npm run check` passed (ESLint, Prettier, 103 unit/component/service/API tests, build). All 26 Playwright tests passed, including the 18 previous regressions. All eight F12–F15 targets were captured and inspected at 1440×900 and 390×844; width, browser-error and image checks passed. API health returned ok, dependency tree passed, and all 49 authoritative asset hashes match. A non-fatal approximately 551 kB main-chunk build warning remains.

See [Expenses behavior](EXPENSES.md) and [Block 4 visual review](design/BLOCK4_VISUAL_REVIEW.md) for references, financial invariants, visual deviations and limits. PDF/OCR, live AI/banking, persistence, real scheduling and production authorization remain unavailable. Exact visual approval and other browser engines are unverified.

Git remains on `feat/authentication` with earlier and current changes uncommitted and unstaged. Nothing staged, committed, pushed, merged, reset, cleaned or switched. Block 4 ends here; Block 5 requires separate authorization.

## Block 5 — 15 November 2026 (Australia/Sydney)

Completed F16 Investment Dashboard, F17 Add/Edit Investment and F18 Details/History in the existing shell. Manual accounts, conditional asset forms, purchases, contributions, withdrawals, sales, distributions, fees, dated valuations and confirmed history corrections use the shared session store. Eight-decimal quantity/price arithmetic uses scaled BigInt and half-up cents; weighted-average basis and history replay prevent overselling and invalid dependent corrections. Currency/workspace isolation and explicit unknown valuations prevent misleading aggregation. Portfolio values and distributions remain separate from confirmed cash income. Home and Dashboard read the same portfolio selectors.

Validation: complete `npm run check` passed: ESLint, Prettier, **144 Vitest tests in 10 files**, production build. Complete Playwright suite: **34 passed**, 17 per viewport, including all 26 previous regressions. All six principal F16–F18 layouts and interaction captures were inspected at 1440×900 and 390×844. Browser errors, missing images and horizontal overflow checks passed. Dependency tree passed; all 49 authoritative asset hashes match. API health returned HTTP 200 with `status: ok` and `service: easyfinance-api`. The build has a non-fatal 601.52 kB main-chunk warning.

All six source SVGs were available; create/edit and unexported interaction states require documented interpretation. See [Investment behavior](INVESTMENTS.md) and [Block 5 visual review](design/BLOCK5_VISUAL_REVIEW.md). No dependencies, schema, financial API, live feeds, brokerage integration, tax engine or cash linking were added. Manual valuations, session-only state, fixed sample dates and final visual approval remain limitations.

Earlier uncommitted work remains on `feat/authentication`. Original assets, authentication, prior visual reviews, Block 4 dialog and dependency lockfile are preserved. Nothing staged, committed, pushed, merged, reset, cleaned or switched. Stop before Block 6.

## Block 6 — 15 November 2026 (Australia/Sydney)

Completed F19 Profile & Settings, F20 Sharing & Permissions and F21 Automations & Notifications inside the existing shell. Personal preferences remain distinct from workspace metadata. Active memberships now determine mock read/write permission across financial services; explicit demo identity switching exercises Owner, Editor, Viewer and revoked access. Invitations require explicit simulated acceptance. Shared automations prepare reviewable invoices through existing invoice math/store, with occurrence/template idempotency and no received-income changes. Header notifications are recipient/workspace scoped and obey implemented preference behavior.

Final corrections preserved the Expenses read-only error contract while distinguishing inaccessible workspaces and Owner-only operations. Destructive actions retain the existing button geometry with red warning treatment and confirmations. Settings sidebar alignment/active state and action sizing were corrected with scoped styles. Automation entity labels distinguish drafts, reminders and workspace reviews. Member summaries exclude other users' personal preferences. The shared dialog regression fix and all previous tests are unchanged.

Validation: targeted Settings/Expenses tests **82 passed**; eight new browser workflows passed independently. Complete `npm run check` passed: ESLint, Prettier, **196 Vitest tests in 11 files**, production build. Complete Playwright: **42 passed**, 21 at each viewport, including all 34 previous browser regressions. F19/F20/F21 were captured and inspected separately at 1440×900 and 390×844, including relevant editors, confirmations and notification states. Browser errors, missing images and horizontal overflow checks passed. Dependency integrity passed; API health returned HTTP 200 / ok. All 49 authoritative assets match their hashes. A non-fatal approximately 649 kB main-chunk warning remains.

See [Settings behavior](SETTINGS_COLLABORATION.md) and [Block 6 visual review](design/BLOCK6_VISUAL_REVIEW.md) for sources, precise preference/notification limits and future integration needs. No real email, security controls, background scheduling, database, production authorization or new dependencies were introduced. Unexported interaction states and typography remain provisional.

The current branch remains `feat/authentication`; earlier uncommitted work is preserved. Changes remain unstaged and uncommitted. Nothing staged, committed, pushed, merged, reset, cleaned or switched. Stop before Block 7.

## Block 7 — 17 November 2026 (Australia/Sydney)

Completed the resumed frontend audit without rebuilding prior modules. Fixed a reproduced invoice discount residual defect with bounded backward allocation, consolidated CSV export escaping/formula neutralization while preserving negative amounts, connected stale Home transaction/review actions, and retained protected-route lazy loading with eager auth pages. Main JS reduced from 649.39 kB to **372.11 kB (116.61 kB gzip)**; no chunk-size warning remains. No dependency, backend or schema additions.

Final `npm run check` passed: ESLint, Prettier, **209 Vitest tests in 12 files**, production build. Final complete Playwright suite: **50 passed**, 25 per viewport, including all 42 earlier regressions and the extended registration-to-Dashboard journey. All 21 screens were reviewed at 1440×900 and 390×844 (42 targets); representative 320/768-width checks also passed. No principal-route console/page errors, missing images or document overflow were reported. API health returned HTTP 200 / ok; installed dependencies and all 49 authoritative asset hashes passed. `git diff --check` passed.

See [frontend audit](FRONTEND_AUDIT.md), [visual evidence](design/BLOCK7_VISUAL_AUDIT.md) and [backend readiness](FRONTEND_BACKEND_READINESS.md). Financial regressions cover shared-ledger updates, invoice allocation/rounding, imports/splits/transfers/exclusions, investment cost basis and automation idempotency. Missing onboarding desktop/mobile and Dashboard mobile references remain provisional; exact font, real-device/multi-browser/CI, formal accessibility and production integration remain pending. CSV safety is byte-tested; spreadsheet application execution was not exercised.

Earlier uncommitted work is preserved on `feat/authentication`; no pre-existing baseline file was deleted, no source assets or old block visual reviews changed, and nothing is staged or committed. No branch, push, merge, reset or cleanup operation occurred. Block 7 ends here; Block 8 is not started.

## Block 8 — 17 November 2026 (Australia/Sydney)

Prepared the authorized PostgreSQL/Prisma foundation, then resumed the existing implementation without rebuilding it. The actual Draw.io DB01–DB09 dictionary enumerates 34 tables; all 34 have mapped Prisma models, scoped relationships, restrictive deletion and indexes. Root JavaScript configuration uses Prisma CLI/Client/adapter 7.10.1 and pg 8.23.1. Financial money uses BIGINT minor units; invoice/investment fractional fields retain exact NUMERIC scales. The unchanged frontend continues using its shared session ledger.

One initial versioned migration was generated and statically reviewed, including normalized identity checks, workspace/currency composite keys, uniqueness, bounded values, invoice rounding/totals, receipt/allocation integrity, exact splits, transfer consistency, owner protection and deferred final-state validation. A workspace write fence is intended to prevent concurrent aggregate write skew; this has **not** been proven on PostgreSQL. Integration tests explicitly cover separate connections at ReadCommitted and Serializable. Final service comparison added optional transaction client and invoice participant references needed by existing filters; no models were added or removed during resumed review.

Executed: Prisma format and validate passed; JavaScript Client generation passed; **13 offline database tests passed**. Complete `npm run check` passed: ESLint, Prettier, **209 Vitest tests in 12 files**, production build (main JS unchanged at 372.11 kB / 116.61 kB gzip). Complete Playwright: **50 passed**, 25 per viewport. Installed dependency integrity passed. API health returned actual HTTP 200 with `status: ok`, `service: easyfinance-api`. `git diff --check` passed. All 49 authoritative assets match manifest hashes. No frontend file changed and no baseline file was deleted.

**Blocked live validation:** no PostgreSQL/Docker/Podman tools or configured database were available. Homebrew exists outside PATH but fails with unsupported macOS 26.6.1 and has an empty Cellar. No system software was installed/updated. `db:test` was attempted and stopped at the explicit disposable-database safety guard, before connecting or executing test bodies; it is not a passing database run. No migration was applied, no live table/index/trigger inspection or seed/rerun occurred, and no migration replay/concurrency result is claimed. These remain release gates, not waived checks.

See [database architecture/34-model matrix](DATABASE_ARCHITECTURE.md), [safe setup and blocker](DATABASE_SETUP.md) and [future frontend/API mapping](DATABASE_FRONTEND_MAPPING.md). The deterministic fictional seed uses a disabled user with no password; live writes require a designated disposable loopback database and explicit acknowledgement. Production authorization, finalized-record correction workflows, investment replay enforcement, recurrence policy, retention and deployment remain future work. No production endpoint or Block 9 was started.

Git remains `feat/authentication`. Unlike the earlier Block 7 report, the actual working tree at the start of Block 8 was clean; a fresh hash baseline was recorded. All existing application source and prior visual reviews were preserved. Block 8 changes remain unstaged/uncommitted; no branch change, stage, commit, push, merge, reset or cleanup was performed.

### Block 8 live PostgreSQL validation — 17 November 2026

Supersedes the missing-server blocker recorded above. The user configured ignored root `.env` and explicitly designated `easyfinance_block8_test` disposable. Read-only inspection verified PostgreSQL 18.7 at 127.0.0.1:5432, role postgres, local data directory, and no preexisting non-system relations/functions before writes. The guard now permits this exact database name while retaining acknowledgement, loopback, production and query-override restrictions; its additional offline test passed.

The existing versioned migration deployed without SQL changes; migration status is current. Catalogs verify 34 domain tables plus migration history, 84 validated foreign keys (31 composite), 60 CHECK constraints, 198 valid indexes and 11 initially deferred constraint triggers (nine financial, two owner). Two explicit fictional seed runs and the seed idempotency test passed; no credentials were created. All **31 live integration tests passed**, including cross-workspace/currency rejection, invoice rounding/discount/tax, allocation limits and duplicate prevention, imports/Keep Both, exact splits, paired transfers, investment precision/relationships, automation idempotency and notification identity. Actual-COMMIT failure and separate-connection ReadCommitted/Serializable allocation races passed: one winner per race and no over-allocation.

Preservation checks: all 49 authoritative assets match SHA-256; frontend file hashes remain unchanged from both Block 8 and live-validation baselines, with no baseline deletions. Dependency integrity and `git diff --check` passed; `.env` remains ignored and the Git index is empty.

Current regression: **14 offline database tests, 209 Vitest tests and 50 Playwright tests passed**. Production build, ESLint and formatting passed; API health returned HTTP 200 / ok. Frontend services remain in-memory and all 21 screens are preserved. See DATABASE_SETUP.md for scope and remaining limits: second fresh-database replay, other PostgreSQL versions, least-privilege roles, production authorization, workload benchmarking and backup/restore remain future work. No database reset/drop or Block 9 work occurred. All changes remain unstaged and uncommitted on feat/authentication.

## Block 9A — 18 November 2026 (Australia/Sydney)

Continued the clean `feat/backend` branch after the user's Block 8 commit. Reverified local PostgreSQL 18.7 and the approved `easyfinance_block8_test` identity/ownership before writes. With explicit approval, created the restricted `easyfinance_9a_app` runtime role; credentials remain only in ignored root `.env`, separate from migration credentials. No database reset, schema/migration change or frontend screen removal.

Implemented versioned Express contracts, Argon2id credentials, hashed opaque cookie sessions, CSRF/Origin defenses, process-local throttling, expiry/revocation/password change, active membership authorization, owner-only membership changes, Prisma lifecycle/diagnostics and safe errors. Accounts and scoped manual transactions support reads, creation, versioned editing, exclusion/restoration and exact expense summary. Idempotent retries and audit writes are transactional; existing splits, source values, transfer pairs and linked receipts remain protected. Shared cash arithmetic preserves transfer neutrality and excludes excluded entries.

Explicit API mode connects authentication/onboarding and F12/F14 to PostgreSQL, including refresh persistence. Other financial screens and shell demo workspace/history remain clearly labeled in-memory demonstrations. All 21 existing screens and original mock workflows are retained; no production integration or Block 9B work was started.

Executed: **26 live API/security tests, 31 live database tests, 14 offline database tests, 220 Vitest tests and 50 existing demo Playwright tests passed**. Two additional full real-API browser journeys passed, one each at 1440×900 and 390×844; four principal captures were inspected. Build/lint/format checks passed. The API-mode main bundle is approximately 375 kB; production builds now explicitly override development NODE_ENV from local configuration. See [Block 9A integration](BLOCK9A_INTEGRATION.md) for evidence, limitations and separate run modes; [authentication](AUTHENTICATION_BACKEND.md) records security decisions and production gaps.

Changes remain unstaged/uncommitted on `feat/backend`. No branch switch, commit, push, merge, destructive cleanup or unrelated database operation occurred.

### Block 9A finalization — 19 November 2026

Final security and preservation review completed. The final API browser run passed both desktop/mobile persistence journeys; complete check passed 220 Vitest tests, lint, formatting and production build, alongside 26 live API tests, 31 database tests, 14 offline tests and 50 demo browser regressions. Both production modes exclude the checked React development markers. Live catalog verification retains 34 domain tables, 84 validated foreign keys, 60 CHECK constraints and 11 deferred triggers; migration status is current. Schema/migration/seed bytes and all 49 authoritative asset hashes remain unchanged. Six API-mode captures were inspected. See BLOCK9A_INTEGRATION.md for final evidence and the resolved concurrent test-run timeout. Block 9A is complete for the approved local development scope; production hardening and remaining API domains are outstanding. Block 9B was not started. All changes remain uncommitted on `feat/backend`.

## Block 9B.1 — 19 November 2026

Continued clean feat/backend-9b at d3d4207. Implemented real Income/Invoices/Clients/Payments APIs and F07–F11 integration using the existing 34-table schema and shared exact invoice calculator. Runtime grants were narrowly extended through a guarded administrator script; the original migration and seed were not changed. Invoice writes and receipt allocation recheck database membership, serialize by workspace and preserve financial constraints. No received income is created by issuing a document; linking a receipt does not double count.

Executed 49 live API tests, 31 live database tests, 14 offline tests and 220 Vitest tests. Lint, formatting, Prisma validation/generation, migration status and default production build passed. Final demo regression passed 50 tests; real-API browser regression passed four workflows across desktop/mobile. Both production builds and API health passed. All 34 domain tables, original schema/migration/seed bytes and 49 authoritative asset hashes are preserved. Block 9B.1 local validation is complete; screenshots, security boundaries and exact evidence are maintained in BLOCK9B1_INVOICES_PAYMENTS.md. No Block 9B.2 work or Git staging/commit/push occurred.

## Block 9B.2 — 20 November 2026

Block 9B.2 implements persistent CSV preview/confirmation, duplicate review, history and category-only ledger updates on feat/backend-9b2. Existing schema and applied migration are preserved; see BLOCK9B2_IMPORT_RECONCILIATION.md for final validation and limits. No Block 9B.3 work.

Final Block 9B.2 validation passed: 72 live API, 31 live database, 14 offline database, 220 Vitest, 50 demo Playwright and six real-API Playwright tests. Both production builds, lint, formatting, Prisma validate/generate/status and API health passed. Original schema/migration/seed and all 49 authoritative assets are preserved. Desktop/mobile review is documented in BLOCK9B2_IMPORT_RECONCILIATION.md.

## Block 9B.3 — 23 November 2026

F16–F18 now use authenticated persistent InvestmentAccount, Investment, InvestmentMovement, InvestmentValuation and ActivityLog operations in API mode. Existing screens, charts and demo mode are preserved. Shared weighted-average calculations, dated valuation signatures, versioned corrections and idempotent transactional commands retain cash-ledger separation. No schema migration was required. See [Block 9B.3 implementation and verification](BLOCK9B3_INVESTMENTS.md) for executed checks, permissions, visual evidence and limits. Home/Dashboard remain separate demonstrations; Block 9B.4 has not started.

Block 9B.3 final verification: 98 live API tests (26 investment cases), 31 database integrity tests, 14 offline database tests and 221 Vitest tests pass. Both production modes build; lint, formatting, Prisma validation/generation, migration status and API health pass. Browser evidence and preservation details are in BLOCK9B3_INVESTMENTS.md. All changes remain uncommitted.

## Block 9B.4 — persistent collaboration/settings configuration (24 November 2026)

Implemented F19–F21 persistence using the existing UI: own profile and notification preferences, Owner workspace metadata, secure local invitations, membership management and shared alert/reminder configurations with pause/archive/history. Session/CSRF/tenant authorization and atomic audit writes preserved. No background execution, email delivery or recurring-template persistence is claimed.

Validation: 119 live API, 31 live database, 14 offline database, 221 Vitest, 50 demo Playwright and 10 real-API Playwright tests passed. Demo/API builds, lint/format, Prisma validation/generation/status, dependency integrity and API health passed. Original schema/migration/seed and all 49 assets preserved; 34 domain tables remain. Desktop/mobile Settings captures and limitations are recorded in [Block 9B.4](BLOCK9B4_COLLABORATION_AUTOMATIONS.md). Work remains uncommitted on feat/backend-9b4; Block 9B.5 not started.

## Block 9B.5 — integration audit (25 November 2026)

Audited all 21 screens and persistent/demo boundaries; see [integration audit](BLOCK9B5_INTEGRATION_AUDIT.md) for the capability matrix, executed checks, financial/security findings and priorities. Corrected client-filtered income attribution for existing bank receipt allocations, with a failing-before/passing-after regression. Added cross-domain revocation coverage and a connected desktop/mobile API/UI journey linking expenses, receipts, CSV duplicate review, investments, settings and permissions. Home/Dashboard and Categories/Rules remain demonstrations; automation remains configuration-only. No schema, migration, seed or asset changes, database reset, deployment or next block.

Final executed audit counts: **121 live API, 31 live PostgreSQL, 14 offline database, 221 Vitest, 50 demo Playwright and 12 API Playwright passed**. Both builds, lint/formatting, Prisma validation/generation/status, dependency integrity, live health and preservation checks passed. All 34 domain tables and 49 authoritative assets are preserved. Production gaps and bounded local performance findings remain explicitly documented; tests do not establish production readiness.

## Block 10A — 26 November 2026

F05 Home, F06 Dashboard and F15 Categories now use authenticated PostgreSQL records in API mode. Shared exact reports reconcile cash, receipts/imports, category splits, balances and manually valued holdings without mixing currencies or posting investment cash. Added category create/edit/archive, version conflicts and historical protection; demo mode preserved. Unsupported AI, historical balance trends and rule execution remain unavailable. See [Block 10A results](BLOCK10A_DASHBOARD_CATEGORIES.md) for final counts, screenshot review and security/performance limitations. No schema or asset changes, reset, deployment or Block 10B work.

Final executed counts: **131 live API, 31 PostgreSQL integrity, 14 offline database, 226 Vitest, 50 demo Playwright and 14 real-API Playwright passed**. Both production builds, lint/format, Prisma validate/generate/status, dependency tree, API health and whitespace checks passed. All 34 domain tables and 49 authoritative assets are preserved. Changes remain uncommitted on feat/backend-10a.

## Block 10B — 26 November 2026

Implemented three CI jobs with ephemeral PostgreSQL 18, immutable action pins, least-privilege token access, fresh-target runtime provisioning, independent server readiness, deterministic browser dates and restricted failure artifacts. Application source, financial behavior, original database foundation and assets are unchanged. Local validation and advisory findings are recorded in [Block 10B](BLOCK10B_CI_QUALITY.md); hosted execution remains unverified. No commit, push, deployment or Block 10C.

Executed locally on fresh PostgreSQL 18.7 at port 55432: **131 API, 31 DB integrity, 14 offline DB, 226 Vitest, 7 infrastructure, 50 demo browser and 14 API browser tests passed**. Both builds, backend syntax, Prisma validate/generate/migrate/status, lifecycle/health, actionlint, lint/format, whitespace and preservation checks passed. Hosted CI remains unexecuted. Audit reports three moderate and three high affected package entries; no dependency upgrade was applied.

## Block 10C — 27 November 2026

Security and operational hardening preserves all prior financial/UI behavior. Patched ESLint/minimatch and scoped Effect without changing Prisma; added readiness, safe auth outcome logging, explicit pool/HTTP bounds and default-credential rejection. Recovery/email verification remain accurately unavailable; requirements and account-audit/delivery gaps are documented. Fresh isolated PostgreSQL backup/restore and regressions are recorded in [Block 10C](BLOCK10C_SECURITY_OPERATIONS.md). No production deployment or next block is authorized.

Final Block 10C results: **236 Vitest, 8 infrastructure, 134 live API/security, 31 database integrity, 31 restored-copy integrity, 14 offline database, 50 demo browser and 14 API browser tests passed**. Both builds, lint/formatting, Prisma checks, health/readiness, zero-advisory npm audit, workflow syntax and preservation checks passed. All changes remain uncommitted; hosted CI for this block has not run.

## Block 10D identity extension

Block 10D adds password-reset and email-verification proof lifecycles, account security events, shared database throttling and supporting React forms. Real email delivery remains explicitly unavailable; only isolated in-process test transports are supported. The original 34-table foundation is preserved with three additive identity tables. API startup now requires the server-only `IDENTITY_RATE_SECRET`; fresh CI bootstrap generates it. See [Block 10D identity security](BLOCK10D_IDENTITY_SECURITY.md) for contracts, migration/grants, security boundaries, validation results and production blockers. Prior block reports are historical results, not evidence for this block.

Block 10D local validation is complete: 241 Vitest, 152 live API/security, 31 database, 31 restored-copy, 14 offline, 8 infrastructure, 50 demo browser and 16 API browser tests passed. Both builds, lint, formatting, Prisma, health/readiness, audit (zero known vulnerabilities), upgrade/restore preservation and 49 asset hashes passed. External email, retention jobs and hosted CI remain pending; no production readiness is claimed. Changes remain uncommitted on `feat/backend-10d`.

## Block 10E — durable identity notification outbox

Block 10E adds one encrypted PostgreSQL outbox (38 application tables), atomic identity proof scheduling, bounded leased processing, retry/idempotency semantics, a restricted worker role and explicit expiry/retention maintenance. Real email remains disabled; only injected test transports are supported. Existing identity routes remain unchanged and queued acknowledgments do not claim delivery. No developer-database migration or external provider was enabled. See [Block 10E email delivery](BLOCK10E_EMAIL_DELIVERY.md) for configuration, lifecycle, security limitations, preservation and exact local validation results.

Block 10E local validation completed on 1 December 2026: **247 Vitest, 168 live API/security, 31 database, 31 restored-copy, 14 offline, 8 infrastructure, 50 demo browser and 16 API browser tests passed (565 total)**. Both production builds, lint, formatting, Prisma validation/generation/status, health/readiness, syntax and preservation checks passed. A compatible cross-spawn lockfile update resolved the new advisory; final npm audit reports zero known vulnerabilities. Seeded upgrade and encrypted-outbox backup/restore passed on isolated fictional databases. All 49 assets and seven baseline database files are preserved. Hosted CI, provider approval and production operations remain pending. Work remains uncommitted on `feat/backend-10e`; no developer-database migration or real email occurred.

## Block 10F — provider-independent Resend integration

The encrypted outbox now supports a disabled-by-default Resend adapter, immutable message snapshots, shared conservative quota reservations and signed raw-body delivery events. One additive provider-budget table brings the total to 39 application tables; historical migrations and the developer database are preserved. No real emails or provider configuration were enabled. See [Block 10F integration](BLOCK10F_RESEND_INTEGRATION.md) for activation prerequisites, API/webhook contracts, limits, migration/grants, exact local checks and remaining production blockers.

Block 10F final local validation: **284 Vitest, 177 API/security, 31 database, 31 restored-copy, 14 offline, 8 infrastructure, 50 demo browser and 16 API browser cases passed (611 total)**. Desktop/mobile identity captures were inspected. Both builds, Prisma, lint/formatting, health/readiness and preservation passed. A development-only minimatch 11.0.10 lockfile patch resolves the newly reported low advisory. Sending stays disabled; hosted CI and separately authorized provider activation remain pending.

## Block 10G — hosting preparation

Prepared same-origin API/static hosting, strict hosted configuration and verified-TLS database contracts, a separately activated worker loop, and non-deploying container/HTTPS checks. No provider was purchased, no public deployment or email activated, and no developer database modified. See [infrastructure readiness](BLOCK10G_INFRASTRUCTURE_READINESS.md) for pricing assumptions, release/recovery runbooks, exact validation and remaining gates. Container validation now passes locally; hosted CI and production infrastructure are not claimed.

Finalization reviewed 10 December 2026: **291 Vitest, 177 API/security, 31 database, 31 restored-copy, 14 offline, 8 infrastructure, 50 demo browser and 16 API browser tests passed**, plus **two HTTPS production-build workflows** (620 combined). All 49 assets and ten database baseline files match. Runtime dependency pruning and configurable shutdown were corrected. Docker Desktop validation subsequently passed for runtime and migration builds, offline Prisma CLI/schema validation, non-root hygiene, health/readiness and graceful shutdown. OpenSSL was added to the build/migration stage; seven affected hosting tests passed again, with lint, formatting and preservation checks. Local acceptance is complete. The user authorized the local commit after final validation, staged-diff and secret/preservation review. Hosted CI and deployment remain pending.

## Block 10H — local operational protection validated (13 December 2026)

Resumed the existing implementation on `feat/backend-10h`. Added streamed authenticated backups, guarded fresh-database restoration, restricted backup credentials, 7-daily/4-weekly retention, local monitoring and persistent alert suppression. External storage, schedules and alert delivery remain disabled. The original 39 tables, four migrations, seed, ten foundation files and 49 authoritative assets are preserved.

Executed 653 passing cases/workflows: 292 Vitest, 177 live API, 31 database, 31 restored-copy, 14 offline database, 8 infrastructure, 50 demo browser, 16 API browser, 2 HTTPS and 32 operations tests. Both builds, Docker validation, quality gates, Prisma, health/readiness and zero-vulnerability audit passed. All database work used a fresh isolated PostgreSQL 18.7 cluster on 55433. See the report for commands, evidence, cost assumptions, recovery/key limitations and production prerequisites. Hosted CI remains pending. No commit, push, deployment or Block 10I work.

### Block 10H clean-runner CI hotfix (13 December 2026)

Fixed missing `.tmp` parent initialization without changing unique rehearsal-directory creation or backup semantics. A clean-copy encrypted rehearsal passed, alongside 34 operations tests, 31 database integrity tests and 31 restored-copy integrity tests. Lint, formatting, whitespace and preservation gates passed; developer data, migrations, seed and assets remain untouched. See [hotfix evidence](BLOCK10H_BACKUP_MONITORING_RECOVERY.md#clean-runner-directory-hotfix--13-december-2026). Hosted CI rerun is pending; no commit or push performed.

## Block 10I — internal security and performance assessment

16 December 2026: see [the assessment and validation report](BLOCK10I_SECURITY_PERFORMANCE.md). Added bounded isolated adversarial/performance checks and a 293-requirement ASVS 5.0.0 evidence inventory. Fixed signed webhook event-type validation and synchronized the browser close test with the existing mutation guard. No financial/schema or design changes. Local evidence is not independent certification or production approval; MFA/password/session and hosted operational gaps remain explicit release concerns. CI retains three jobs and adds local-pattern SAST, target guards and a small financial performance smoke. No commit, deployment or Block 10J work is authorized.

## Block 10J — final acceptance

See [the acceptance report and release-blocker register](BLOCK10J_FINAL_ACCEPTANCE.md) for the current V1 API/demo scope, logout/relogin and PostgreSQL reconciliation, desktop/mobile evidence, corrected 253-requirement ASVS inventory, and exact validation results. Changes are limited to acceptance coverage, browser-runner isolation, truthful Expenses copy and documentation. Founder-only deployment and external-user release remain blocked by explicit security/hosted operational gates; no risks were accepted, services provisioned, real emails sent or developer database modified. Hosted CI for this block is pending. No commit or Block 11 work is authorized.

## Block 11A — 17 December 2026

Completed release-blocker consolidation and private-staging planning from clean baseline `47c4ae5` on `feat/backend-11a`. Patched Vite 8.3.5 to 8.3.7 (all consumers), upgraded migration-stage Debian packages and removed unused global package managers. Added a failing-before/passing-after resolver regression and migration hygiene assertion. Final local suites: 678 cases/workflows passed. Runtime retains nine high advisory entries; all release gates remain blocked. See [full evidence and approvals](BLOCK11A_RELEASE_GATE_READINESS.md). No schema, seed, original asset or product-screen change; no developer DB operation, provisioning, commit or push.

## Block 11A.1 — targeted security hardening

From clean `1cd8647` on `feat/backend-11a-hardening`: strengthened new-password validation and offline screening configuration, implemented persisted 30-minute idle timeout and serialized five-session cap/replacement login, and updated auth messages. No migration or financial behavior change. See [hardening evidence](BLOCK11A1_SECURITY_HARDENING.md) for final tests, image findings and explicit MFA/corpus/session-inventory limitations. All release gates remain blocked.

Block 11A.1 final local validation: **691 passing cases/workflows** (297 Vitest, 204 live API, 31 database, 31 restored integrity, 14 offline, 34 operations, 9 infrastructure, 50 demo browser, 18 API browser, 2 HTTPS and 1 target guard). Both builds, Docker startup, Prisma, lint/format, audit and preservation passed. Container advisories remain unchanged and Gates A/B/C remain blocked. See [full evidence](BLOCK11A1_SECURITY_HARDENING.md). No hosted CI or commit is claimed.

## Block 11A.2 — 18 December 2026

Implemented the additive MFA lifecycle on `feat/backend-11a-mfa` from clean `1d4e461`. Four new tables preserve the original 39, with encrypted factors, hashed challenges/recovery codes and session assurance. Current validation is in [the MFA report](BLOCK11A2_MFA_IMPLEMENTATION.md); hosted CI and production gates remain pending. No Git writes or developer database operations.

Block 11A.2 final local validation: **715 passing cases/workflows**, zero final failures/skips (303 Vitest, 219 API, 31 database, 31 restored integrity, 14 offline, 35 operations, 9 infrastructure, 50 demo browser, 20 API browser, 2 HTTPS and 1 target guard). Both builds, Docker runtime/migration validation, Prisma, lint/format, npm audit and preservation passed. Forty-three application tables are verified; all original assets/migrations/seed are preserved. Legacy 39-table manifest compatibility is tested; the live restore uses 43 tables. Production gates remain blocked and hosted CI is pending. See [full final evidence](BLOCK11A2_MFA_IMPLEMENTATION.md).

## Block 11A.3 — final local security controls

From clean `aad5505` on `feat/backend-11a-final-security`: implemented own-session management, optional cohort/all mandatory-MFA policy and corpus freshness/operator validation. No schema/migration/seed change. Docker high findings remain unresolved; no production corpus or hosted infrastructure is provisioned. [The final readiness report](BLOCK11A3_FINAL_SECURITY_READINESS.md) records exact validation and blocked release gates.

Block 11A.3 final local validation: **729 passing cases/workflows**, zero final failures/skips (305 Vitest, 227 API, 31 database, 31 restored integrity, 14 offline, 35 operations, 9 infrastructure, 50 demo browser, 24 API browser, 2 HTTPS and 1 target guard). Both production builds, Docker runtime/migration validation, Prisma, lint/format and preservation passed. npm audit reports zero known npm vulnerabilities; nine high container findings remain unresolved. All 43 tables, existing migrations/seed and 49 assets are preserved. Production corpus approval and hosted controls remain pending; Gates A/B/C remain blocked. No commit, deployment or developer database modification.

## Block 11B — closed synthetic-data beta

Block 11B technical Railway deployment is live with an empty invitation registry. See [actual resources, checks and blockers](BLOCK11B_CLOSED_BETA.md). PostgreSQL 18.7, 43 application tables and five migrations were verified; external tester activation remains blocked.

21 December operational follow-up: [hosted operations evidence](BLOCK11B_OPERATIONS_EVIDENCE.md) records a real encrypted hosted logical backup, isolated restoration, 44 matching public-table row snapshots and 31 passing restored financial tests. Native Railway backups were refused on the current plan; scheduled backups, alerts and tester prerequisites remain blocked. Live deployment/source provenance was checked without redeployment or live database writes.

22 December: [Block 11B release/operations](BLOCK11B_RELEASE_OPERATIONS.md) adds locally reviewed release gating and backup automation. Hosted activation, independent R2 restore, alert delivery, corpus approval and custom-domain selection remain pending.
