import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { assessmentTarget } from '../security/target.js';
import { disposableClient } from '../../database/scripts/client.js';
import {
  createRuntimeClient,
  diagnoseRuntime,
} from '../../apps/api/src/db/runtime.js';
import { createApp } from '../../apps/api/src/app.js';
import { hashPassword } from '../../apps/api/src/security/passwords.js';
const target = assessmentTarget();
const smoke = process.argv.includes('--smoke');
if (process.argv.slice(2).some((x) => x !== '--smoke'))
  throw new Error('Unsupported benchmark option');
const users = smoke ? [1, 4] : [1, 10, 25, 50];
const admin = disposableClient(),
  db = createRuntimeClient();
const config = { nodeEnv: 'test', webOrigin: 'http://localhost:5173' };
let server;
const report = {
  recordedAt: new Date().toISOString(),
  mode: smoke ? 'smoke' : 'bounded-local',
  target,
  node: process.version,
  platform: `${os.platform()}-${os.arch()}`,
  cpus: os.cpus().length,
  memoryBytes: os.totalmem(),
  profiles: [],
};
const deadline = setTimeout(() => {
  console.error('Benchmark total deadline exceeded');
  process.exit(1);
}, 180000);
try {
  await diagnoseRuntime(db);
  server = createApp({ db, config }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const loginTimes = [];
  async function call(cookie, path, body) {
    const start = performance.now();
    const r = await fetch(origin + '/api/v1' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Origin: config.webOrigin,
        'X-EasyFinance-CSRF': '1',
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    const json = await r.json();
    return {
      status: r.status,
      data: json.data,
      errorCode:
        typeof json.error?.code === 'string' &&
        /^[A-Z_]+$/.test(json.error.code)
          ? json.error.code
          : undefined,
      cookie: r.headers.get('set-cookie')?.split(';')[0],
      ms: performance.now() - start,
    };
  }
  const password = 'Fictional-benchmark-password!';
  const passwordHash = await hashPassword(password);
  const identities = [];
  // Sequential login respects the real hashing concurrency and IP rate limits.
  for (let i = 0; i < Math.max(...users); i++) {
    const email = `benchmark-${randomUUID()}@example.test`;
    const u = await admin.user.create({
      data: { email, fullName: 'Fictional benchmark', passwordHash },
    });
    const login = await call(null, '/auth/login', { email, password });
    assert.equal(login.status, 200);
    loginTimes.push(login.ms);
    identities.push({ id: u.id, cookie: login.cookie });
  }
  const onboard = await call(identities[0].cookie, '/onboarding', {
    workspaceName: 'Bounded benchmark only',
    currency: 'AUD',
  });
  assert.equal(onboard.status, 200);
  const wid = onboard.data.id,
    root = `/workspaces/${wid}`;
  await admin.workspaceMember.createMany({
    data: identities
      .slice(1)
      .map((u) => ({ workspaceId: wid, userId: u.id, role: 'editor' })),
  });
  const account = (await call(identities[0].cookie, root + '/accounts'))
    .data[0];
  const bookingDate = new Date('2026-11-19');
  await admin.financialAccount.update({
    where: { id: account.id },
    data: { openingDate: new Date('2026-11-01') },
  });
  const accountCount = smoke ? 1 : 20;
  if (accountCount > 1)
    await admin.financialAccount.createMany({
      data: Array.from({ length: accountCount - 1 }, (_, i) => ({
        workspaceId: wid,
        name: `Fictional account ${i}`,
        currency: 'AUD',
        openingDate: new Date('2026-11-01'),
      })),
    });
  const fixtureCount = smoke ? 100 : 1000;
  await admin.transaction.createMany({
    data: Array.from({ length: fixtureCount }, (_, i) => ({
      workspaceId: wid,
      accountId: account.id,
      currency: 'AUD',
      bookingDate,
      originalDate: bookingDate,
      description: `Fictional row ${i}`,
      originalDescription: `Fictional row ${i}`,
      amountMinor: -100n,
      originalAmountMinor: -100n,
      type: 'expense',
      createdById: identities[0].id,
    })),
  });
  const percentile = (values, p) =>
    [...values].sort((a, b) => a - b)[
      Math.max(0, Math.ceil(values.length * p) - 1)
    ] || 0;
  const summarize = (values) => ({
    count: values.length,
    p50Ms: percentile(values, 0.5),
    p95Ms: percentile(values, 0.95),
    p99Ms: percentile(values, 0.99),
  });
  report.login = summarize(loginTimes);
  report.fixture = {
    transactions: fixtureCount,
    accounts: accountCount,
    workspaces: 1,
    authenticatedUsers: identities.length,
  };
  const reads = [
    '/auth/session',
    root + '/accounts?currency=AUD',
    root + '/transactions?currency=AUD&limit=20',
    root + '/categories',
    root + '/dashboard?currency=AUD&start=2026-11-01&end=2026-11-25',
    root + '/expenses/summary?currency=AUD',
  ];
  const preview = {
    fileName: 'benchmark.csv',
    csv: 'date,description,amount,currency\n2026-11-19,Fictional preview,-2.34,AUD',
    accountId: account.id,
    currency: 'AUD',
    mapping: {
      date: '0',
      description: '1',
      amount: '2',
      currency: '3',
      reference: '',
      debit: '',
      credit: '',
    },
    options: {
      delimiter: 'auto',
      dateFormat: 'iso',
      decimal: 'dot',
      start: '2026-11-01',
      end: '2026-11-30',
    },
  };
  const [initialStats] =
    await admin.$queryRaw`SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()`;
  let expectedWrites = 0;
  for (const concurrency of users) {
    for (const kind of ['read', 'write']) {
      // Warm cache outside measurement; stagger each virtual user by 10 ms.
      for (const path of reads)
        assert.equal((await call(identities[0].cookie, path)).status, 200);
      const samples = [],
        statuses = {},
        endpoint = {};
      const cpu = process.cpuUsage(),
        start = performance.now();
      let rssMax = process.memoryUsage().rss,
        activeMax = 0,
        lockWaitMax = 0;
      let monitoring = false;
      const monitor = setInterval(async () => {
        rssMax = Math.max(rssMax, process.memoryUsage().rss);
        if (monitoring) return;
        monitoring = true;
        try {
          const [s] =
            await admin.$queryRaw`SELECT count(*) FILTER (WHERE state='active')::int AS active, count(*) FILTER (WHERE wait_event_type='Lock')::int AS waiting FROM pg_stat_activity WHERE datname=current_database()`;
          activeMax = Math.max(activeMax, s.active);
          lockWaitMax = Math.max(lockWaitMax, s.waiting);
        } finally {
          monitoring = false;
        }
      }, 100);
      try {
        await Promise.all(
          identities.slice(0, concurrency).map(async (u, index) => {
            await delay(index * 10);
            for (let i = 0; i < (smoke ? 2 : 8); i++) {
              const path =
                kind === 'read'
                  ? i === 6
                    ? root +
                      '/transactions?currency=AUD&search=Fictional&limit=20'
                    : i === 7
                      ? root + '/imports/preview'
                      : reads[i % reads.length]
                  : root + '/transactions';
              const body =
                kind === 'write'
                  ? {
                      id: randomUUID(),
                      accountId: account.id,
                      currency: 'AUD',
                      date: '2026-11-19',
                      description: 'Fictional measured write',
                      type: 'expense',
                      amountMinor: '-101',
                    }
                  : i === 7
                    ? preview
                    : undefined;
              const r = await call(u.cookie, path, body);
              samples.push(r.ms);
              statuses[r.status] = (statuses[r.status] || 0) + 1;
              const label =
                kind === 'read'
                  ? [
                      'session',
                      'accounts',
                      'transactions',
                      'categories',
                      'dashboard',
                      'summary',
                      'filteredTransactions',
                      'csvPreview',
                    ][i]
                  : 'createTransaction';
              if (r.status !== 200)
                console.error({
                  endpoint: label,
                  status: r.status,
                  code: r.errorCode,
                });
              (endpoint[label] ||= []).push(r.ms);
              if (kind === 'write' && r.status === 200) expectedWrites++;
              await delay(20);
            }
          }),
        );
      } finally {
        clearInterval(monitor);
        while (monitoring) await delay(5);
      }
      const durationMs = performance.now() - start,
        used = process.cpuUsage(cpu);
      report.profiles.push({
        concurrency,
        kind,
        ...summarize(samples),
        durationMs,
        requestsPerSecond: (samples.length * 1000) / durationMs,
        statuses,
        processCpuMs: (used.user + used.system) / 1000,
        rssMaxBytes: rssMax,
        activeConnectionsMax: activeMax,
        lockWaitMax,
        endpoints: Object.fromEntries(
          Object.entries(endpoint).map(([key, value]) => [
            key,
            summarize(value),
          ]),
        ),
      });
      assert.deepEqual(Object.keys(statuses), ['200']);
    }
  }
  const totals = await admin.transaction.aggregate({
    where: { workspaceId: wid },
    _count: true,
    _sum: { amountMinor: true },
  });
  assert.equal(totals._count, fixtureCount + expectedWrites);
  assert.equal(
    totals._sum.amountMinor,
    -BigInt(fixtureCount) * 100n - BigInt(expectedWrites) * 101n,
  );
  assert.equal(
    await admin.activityLog.count({
      where: { workspaceId: wid, entityType: 'transaction', action: 'created' },
    }),
    expectedWrites,
  );
  report.integrity = {
    passed: true,
    confirmedWrites: expectedWrites,
    finalRows: totals._count,
    amountMinor: totals._sum.amountMinor.toString(),
  };
  const plan =
    await admin.$queryRaw`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id, amount_minor FROM transactions WHERE workspace_id=${wid}::uuid AND currency='AUD' ORDER BY booking_date DESC, id LIMIT 20`;
  // Only timing/plan shape, never statement parameters or record contents.
  const p = plan[0]['QUERY PLAN'][0];
  const [finalStats] =
    await admin.$queryRaw`SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()`;
  report.deadlocksDelta = Number(finalStats.deadlocks - initialStats.deadlocks);
  assert.equal(report.deadlocksDelta, 0);
  report.queryPlan = {
    executionMs: p['Execution Time'],
    planningMs: p['Planning Time'],
    rootNode: p.Plan['Node Type'],
    rows: p.Plan['Actual Rows'],
  };
  await mkdir('.tmp/10i', { recursive: true, mode: 0o700 });
  await writeFile(
    `.tmp/10i/benchmark-${smoke ? 'smoke' : 'full'}.json`,
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      profiles: report.profiles.length,
      requests: report.profiles.reduce((n, p) => n + p.count, 0),
      integrity: report.integrity,
    }),
  );
} catch (error) {
  // Avoid URLs, SQL, request bodies and credentials in test telemetry.
  console.error('Isolated benchmark failed; inspect assertions locally.');
  if (error.code === 'ERR_ASSERTION')
    console.error({ expected: error.expected, actual: error.actual });
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await Promise.all([admin.$disconnect(), db.$disconnect()]);
}
