# Block 10I benchmark results

Completed 16 December 2026. Recorded timestamp: 2026-12-16T08:53:36.967Z. This is a short local bounded benchmark, not a production capacity test or independent performance certification.

## Environment and method

Node v24.19.0, darwin-arm64, 8 logical CPUs, 16.0 GiB host RAM. PostgreSQL 18.7 on loopback port 55434, dedicated disposable CI database, restricted runtime role with pool maximum 10. Application and load generator share one process/host; CPU and RSS include both. PostgreSQL CPU/RSS are not included. The 100 ms DB sampler includes its own observer and any other cluster activity, so values are upper-bound observations, not per-endpoint attribution.

Dataset: 1000 original expense rows, 20 AUD accounts, one shared workspace, 50 real authenticated fictional users. Each phase warms six read paths; users ramp at 10 ms intervals, execute eight measured requests each with 20 ms pacing. Reads cover session, accounts, transactions, categories, dashboard, expense summary, filtered transactions and noncommitting CSV preview. Writes create eight transactions per user. Sequential login setup remains outside profile throughput and respects authentication limits. No rate limit is disabled.

The endpoint timer includes network, response parsing and application/database work. RPS denominator includes ramp and pacing. Percentiles use nearest rank, so small samples are coarse. Maximum 50 users; 1,376 measured requests; 15-second per-request and 180-second process bounds. No arbitrary external target is accepted.

## Measured profiles

| Users | Workload | Requests | Duration s | RPS    | P50 ms | P95 ms | P99 ms | HTTP errors | Process CPU ms | Peak RSS MiB | Active DB max | Lock waits max |
| ----- | -------- | -------- | ---------- | ------ | ------ | ------ | ------ | ----------- | -------------- | ------------ | ------------- | -------------- |
| 1     | read     | 8        | 0.25       | 31.43  | 6.37   | 23.36  | 23.36  | 0           | 85.7           | 432.6        | 1             | 0              |
| 1     | write    | 8        | 0.24       | 33.03  | 8.95   | 11.73  | 11.73  | 0           | 32.2           | 418.6        | 2             | 0              |
| 10    | read     | 80       | 0.57       | 139.96 | 34.03  | 82.36  | 100.61 | 0           | 547.7          | 462.9        | 9             | 8              |
| 10    | write    | 80       | 0.34       | 237.83 | 10.30  | 28.01  | 35.69  | 0           | 216.9          | 480.0        | 5             | 4              |
| 25    | read     | 200      | 1.39       | 144.21 | 91.54  | 275.08 | 300.02 | 0           | 1320.5         | 611.6        | 11            | 9              |
| 25    | write    | 200      | 0.68       | 293.67 | 28.06  | 69.15  | 79.48  | 0           | 487.4          | 613.1        | 10            | 8              |
| 50    | read     | 400      | 2.64       | 151.47 | 190.85 | 387.07 | 426.18 | 0           | 2788.1         | 619.3        | 11            | 9              |
| 50    | write    | 400      | 1.28       | 313.09 | 84.82  | 125.00 | 137.01 | 0           | 971.1          | 620.5        | 11            | 9              |

Sequential login: 50 requests, P50 25.08 ms, P95 30.21 ms, P99 92.40 ms. Login is not a 50-way brute-force benchmark.

## Financial and database evidence

All 688 writes were confirmed; final 1688 rows total exactly -169488 AUD minor units, matching the original fixture plus committed writes. Exactly one transaction-created audit exists per measured write. Deadlock counter delta: 0. No HTTP failures were observed in the completed workload. Prior independent-connection financial conflict tests remain part of the 195-case API and 31-case database suites.

A parameterized EXPLAIN ANALYZE/BUFFERS query for workspace/currency/date-ordered transactions returned 20 rows with root Limit, planning 0.057 ms and execution 0.325 ms. This is one representative query, not every SQL statement. SQL text with IDs and financial content is not persisted in the result artifact.

## Interpretation and limits

Shared-workspace row locking produces waits as concurrency rises. Per-account balance aggregation also scales with account count (source review establishes one aggregate per returned account); this workload has 20 accounts but does not isolate its causal latency contribution. No N+1 fix is claimed. Retaining locks protects revocation ordering; changing them requires dedicated race tests and design review. Large summary reads, deep pagination, multi-tenant load, long-running imports, cold caches, memory growth, database-host CPU, network latency and million-row plans are not characterized. Worker queue latency is not measured here: delivery is disabled; existing lease/retry tests do not establish throughput.

Provisional next-stage target: zero incorrect financial writes, less than 1% unexpected HTTP errors, and P95 below 1 second for ordinary authenticated operations at 10 users on a specified hosted dataset. These are proposed targets, not an SLA or a claim for the 50-user profile. Confirm budgets on hosted infrastructure and longer runs before choosing pool/compute sizes. CI intentionally asserts HTTP success and financial reconciliation rather than machine-dependent latency thresholds.

## Reproduction and retained evidence

With the acknowledged private isolated environment loaded and real email disabled, run `EASYFINANCE_ASSESSMENT=yes npm run performance:benchmark`. CI uses `npm run performance:smoke`: 1/4 users, 100 starting rows, 20 measured requests, 10 confirmed writes, four profiles. A new unique workspace is created each invocation. The guard rejects developer database names, mismatched endpoints and production mode. No reset or deletion is performed.

Aggregate source artifacts: ignored `.tmp/10i/benchmark-full.json` and `benchmark-smoke.json`. The earlier 1,032-request/516-write run used one account and six requests per phase; its figures are not mixed with this expanded run. Interrupted disk-full and invalid-preview-fixture runs are failures, not samples in this table. The preview fixture was corrected to avoid intentionally exceeding the 100-candidate limit.
