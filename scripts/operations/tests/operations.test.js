import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  stat,
  symlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import {
  backupStore,
  disabledStorage,
  publishBackup,
} from '../backup-store.js';
import { boundedProcess, restoreFresh } from '../postgres-backup.js';
import {
  evaluateHealth,
  alertDispatcher,
  fakeAlertReceiver,
  backupDiagnostics,
  databaseDiagnostics,
} from '../monitoring.js';
const key = randomBytes(32).toString('hex');
const fixture = Buffer.from('Fictional financial snapshot; no real users');
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'ef-backup-test-'));
  const store = await backupStore(root);
  return { root, store };
}
const save = (store, options = {}) =>
  store.create({
    input: Readable.from([fixture]),
    key,
    schemaHash: 'a'.repeat(64),
    ...options,
  });
test('encrypted artifact round-trip, manifest, permissions and no plaintext', async () => {
  const { root, store } = await setup(),
    m = await save(store);
  let plain = Buffer.alloc(0);
  assert.equal(m.tables, 43);
  assert.equal(m.pgMajor, 18);
  assert.equal((await stat(join(root, m.id, 'dump.enc'))).mode & 0o777, 0o600);
  assert.equal(
    (await readFile(join(root, m.id, 'dump.enc'))).includes(fixture),
    false,
  );
  await store.restoreStream(
    m.id,
    key,
    new Writable({
      write(c, _e, cb) {
        plain = Buffer.concat([plain, c]);
        cb();
      },
    }),
  );
  assert.deepEqual(plain, fixture);
  assert.deepEqual(await store.verify(m.id, key), m);
});
for (const kind of [
  'wrong key',
  'ciphertext',
  'manifest',
  'truncated',
  'missing',
])
  test(`rejects ${kind} before releasing plaintext`, async () => {
    const { root, store } = await setup(),
      m = await save(store);
    const file = join(root, m.id, 'dump.enc');
    if (kind === 'ciphertext') {
      const b = await readFile(file);
      b[0] ^= 1;
      await writeFile(file, b);
    }
    if (kind === 'manifest') {
      const f = join(root, m.id, 'manifest.json');
      const e = JSON.parse(await readFile(f));
      e.manifest.tables = 1;
      await writeFile(f, JSON.stringify(e));
    }
    if (kind === 'truncated') await writeFile(file, Buffer.alloc(1));
    if (kind === 'missing')
      await writeFile(join(root, m.id, 'manifest.json'), '{}');
    let count = 0;
    const sink = new Writable({
      write(_c, _e, cb) {
        count++;
        cb();
      },
    });
    await assert.rejects(
      store.restoreStream(
        m.id,
        kind === 'wrong key' ? randomBytes(32).toString('hex') : key,
        sink,
      ),
    );
    assert.equal(count, 0);
  });
test('missing/weak keys fail without a committed backup', async () => {
  const { store } = await setup();
  await assert.rejects(save(store, { key: '' }));
  await assert.rejects(save(store, { key: '0'.repeat(64) }));
  assert.deepEqual(await store.list(), []);
});
test('failed input cleans partial artifact and releases lock', async () => {
  const { root, store } = await setup();
  await assert.rejects(
    save(store, {
      input: Readable.from(
        (async function* () {
          yield fixture;
          throw Error('sensitive input');
        })(),
      ),
    }),
  );
  assert.deepEqual(await readdir(root), []);
  await save(store);
});
test('interruption publishes no incomplete artifact', async () => {
  const { root, store } = await setup();
  const c = new AbortController();
  c.abort();
  await assert.rejects(save(store, { signal: c.signal }));
  assert.deepEqual(await readdir(root), []);
});
test('overlapping jobs are rejected without overwriting the first', async () => {
  const { store } = await setup();
  let release;
  const running = store.locked(() => new Promise((r) => (release = r)));
  while (!release) await new Promise((r) => setImmediate(r));
  await assert.rejects(save(store));
  release();
  await running;
  await save(store);
});
test('rejects symlink destination and world-readable storage', async () => {
  const { root } = await setup();
  const link = root + '-link';
  await symlink(root, link);
  await assert.rejects(backupStore(link));
  const { chmod } = await import('node:fs/promises');
  await chmod(root, 0o755);
  await assert.rejects(backupStore(root));
});
test('retention keeps daily/weekly points and never deletes last verified artifact', async () => {
  const { store } = await setup();
  for (let d = 0; d < 40; d += 3)
    await save(store, { now: new Date(Date.UTC(2026, 10, 1 + d)) });
  const now = new Date('2026-12-11T00:00:00Z');
  const result = await store.retain({ key, now });
  assert.ok(result.deleted > 0);
  assert.ok(result.kept >= 4);
  const later = await store.retain({ key, now: new Date('2028-01-01') });
  assert.equal(later.kept, 1);
  assert.equal((await store.list()).length, 1);
});
test('corrupted backup is quarantined from retention decisions', async () => {
  const { root, store } = await setup();
  const m = await save(store, { now: new Date('2020-01-01') });
  await writeFile(join(root, m.id, 'dump.enc'), 'broken');
  const good = await save(store, { now: new Date('2021-01-01') });
  const r = await store.retain({ key, now: new Date('2028-01-01') });
  assert.equal(r.invalid, 1);
  assert.equal(r.kept, 1);
  assert.equal((await store.verify(good.id, key)).id, good.id);
});
test('disabled and failing storage cannot claim acceptance', async () => {
  await assert.rejects(publishBackup(disabledStorage, {}), /storage failed/);
  await assert.rejects(
    publishBackup(
      {
        async putIfAbsent() {
          throw Error('secret');
        },
      },
      {},
    ),
    /storage failed/,
  );
  await assert.rejects(
    publishBackup(
      {
        async putIfAbsent() {
          return {};
        },
      },
      {},
    ),
  );
  assert.deepEqual(
    await publishBackup(
      {
        async putIfAbsent() {
          return { acknowledged: true };
        },
      },
      {},
    ),
    { stored: true },
  );
});
test('child timeout is bounded and raw stderr is discarded', async () => {
  const p = boundedProcess(
    process.execPath,
    ['-e', "console.error('private-password');setInterval(()=>{},1000)"],
    { timeoutMs: 30 },
  );
  p.child.stdin.end();
  p.child.stdout.resume();
  assert.equal(await p.done, false);
});
test('child interruption is bounded', async () => {
  const c = new AbortController();
  const p = boundedProcess(
    process.execPath,
    ['-e', 'setInterval(()=>{},1000)'],
    { signal: c.signal },
  );
  p.child.stdin.end();
  p.child.stdout.resume();
  c.abort();
  assert.equal(await p.done, false);
});
test('restore rejects developer or remote targets before database access', async () => {
  for (const host of ['127.0.0.1', 'remote.test'])
    await assert.rejects(
      restoreFresh({
        store: {},
        key,
        id: 'x',
        source: {
          DATABASE_URL: `postgresql://postgres:fictional@${host}/easyfinance_block8_test`,
          EASYFINANCE_DISPOSABLE_DB: 'yes',
          EASYFINANCE_BACKUP_REHEARSAL: 'yes',
        },
      }),
    );
});
test('backup age derives only from verified artifacts and detects corruption', async () => {
  const { root, store } = await setup();
  const now = Date.now(),
    m = await save(store, { now: new Date(now - 27 * 3600000) });
  assert.equal((await backupDiagnostics(store, key, now)).backupAgeHours, 27);
  await writeFile(join(root, m.id, 'dump.enc'), 'bad');
  const d = await backupDiagnostics(store, key, now);
  assert.equal(d.backupCorrupt, true);
  assert.equal(d.backupAgeHours, undefined);
});
const healthy = {
  api: true,
  database: true,
  backupAgeHours: 1,
  restoreAgeDays: 1,
  storagePercent: 20,
  backlog: 0,
  quotaPercent: 0,
  deliveryFailures: 0,
  http5xxPercent: 0,
  restarts: 0,
  workerEnabled: true,
  heartbeatAgeSeconds: 1,
};
test('healthy and unknown monitoring states are distinct', () => {
  assert.deepEqual(evaluateHealth(healthy), []);
  assert.ok(
    evaluateHealth({ api: true, database: true }).some(
      (x) => x.code === 'backup_age_unknown',
    ),
  );
});
test('warning and critical thresholds include worker, quota and failures', () => {
  const a = evaluateHealth({
    ...healthy,
    backupAgeHours: 27,
    storagePercent: 95,
    quotaPercent: 100,
    heartbeatAgeSeconds: 400,
    restoreFailed: true,
  });
  assert.ok(a.some((x) => x.code === 'backup_age' && x.severity === 'warning'));
  for (const code of ['storage', 'quota', 'worker_stale', 'restoreFailed'])
    assert.ok(a.some((x) => x.code === code && x.severity === 'critical'));
});
test('alerts deduplicate, escalate, bound volume and never send sensitive fields', async () => {
  const receiver = fakeAlertReceiver();
  const d = alertDispatcher({ receiver, maxPerRun: 1 });
  const a = [
    { code: 'backup_age', severity: 'warning', password: 'secret' },
    { code: 'storage', severity: 'warning' },
  ];
  assert.deepEqual(await d.dispatch(a, 1000), {
    sent: 1,
    suppressed: 1,
    failed: 0,
  });
  assert.equal((await d.dispatch(a.slice(0, 1), 1001)).suppressed, 1);
  await d.dispatch([{ code: 'backup_age', severity: 'critical' }], 1002);
  assert.equal(receiver.messages.length, 2);
  assert.ok(!JSON.stringify(receiver.messages).includes('secret'));
  const restart = alertDispatcher({ receiver, state: d.state });
  assert.equal(
    (
      await restart.dispatch(
        [{ code: 'backup_age', severity: 'critical' }],
        1003,
      )
    ).suppressed,
    1,
  );
});
test('disabled alerts do not claim successful delivery', async () => {
  assert.equal(
    (
      await alertDispatcher().dispatch([
        { code: 'api_unavailable', severity: 'critical' },
      ])
    ).failed,
    1,
  );
});
test('database diagnostics fail closed and never serialize private errors', async () => {
  const result = await databaseDiagnostics({
    query() {
      throw Error('password financial records');
    },
  });
  assert.deepEqual(result, { database: false });
});

test('failed receiver attempts are bounded and suppressed across runs', async () => {
  let calls = 0;
  const d = alertDispatcher({
    receiver: {
      async send() {
        calls++;
        throw Error('private');
      },
    },
    maxPerRun: 1,
  });
  const alerts = [
    { code: 'backup_age', severity: 'critical' },
    { code: 'storage', severity: 'critical' },
  ];
  assert.deepEqual(await d.dispatch(alerts, 1000), {
    sent: 0,
    suppressed: 1,
    failed: 1,
  });
  assert.equal((await d.dispatch(alerts.slice(0, 1), 1001)).suppressed, 1);
  assert.equal(calls, 1);
});
test('alert suppression survives a new operator process and clears on recovery', async () => {
  const { dispatchLocal } = await import('../alert-state.js');
  const { store } = await setup();
  const receiver = fakeAlertReceiver();
  const a = [{ code: 'api_unavailable', severity: 'critical' }];
  assert.equal(
    (await dispatchLocal(store, a, { receiver, now: 1000 })).sent,
    1,
  );
  assert.equal(
    (await dispatchLocal(store, a, { receiver, now: 1001 })).suppressed,
    1,
  );
  await dispatchLocal(store, [], { receiver, now: 1002 });
  assert.equal(
    (await dispatchLocal(store, a, { receiver, now: 1003 })).sent,
    1,
  );
});
test('restore verification receipts are authenticated and monitored', async () => {
  const { root, store } = await setup(),
    m = await save(store);
  await store.recordRehearsal(m.id, key, new Date('2026-12-01'));
  assert.equal(
    (await backupDiagnostics(store, key, Date.parse('2026-12-03')))
      .restoreAgeDays,
    2,
  );
  const f = join(root, '.rehearsal.json'),
    r = JSON.parse(await readFile(f));
  r.record.verifiedAt = '2026-12-02';
  await writeFile(f, JSON.stringify(r));
  assert.equal((await backupDiagnostics(store, key)).restoreFailed, true);
});
test('log diagnostics are bounded, timestamped, allowlisted and detect failures', async () => {
  const { logSignals } = await import('../log-signals.js'),
    now = Date.now(),
    timestamp = new Date(now - 10000).toISOString();
  const text = [
    { event: 'email_worker_heartbeat', timestamp, password: 'secret' },
    { event: 'http_window', timestamp, requests: 100, serverErrors: 10 },
    { event: 'startup', timestamp },
    { event: 'restore_failed', timestamp },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n');
  const r = logSignals(text, now);
  assert.equal(r.heartbeatAgeSeconds, 10);
  assert.equal(r.http5xxPercent, 10);
  assert.equal(r.restoreFailed, true);
  assert.equal(r.restarts, 1);
  assert.ok(!JSON.stringify(r).includes('secret'));
  assert.throws(() => logSignals('x'.repeat(1048577)));
});

test('retention respects exact daily cutoff, same-day grouping and future artifacts', async () => {
  const { store } = await setup();
  const now = new Date('2026-12-13T12:00:00Z');
  const boundary = await save(store, { now: new Date('2026-12-06T12:00:00Z') });
  const within = await save(store, { now: new Date('2026-12-06T12:00:01Z') });
  const olderToday = await save(store, {
    now: new Date('2026-12-13T10:00:00Z'),
  });
  const latest = await save(store, { now: new Date('2026-12-13T11:00:00Z') });
  const future = await save(store, { now: new Date('2026-12-14T00:00:00Z') });
  await assert.rejects(store.retain({ key, daily: 0 }));
  await store.retain({ key, now, daily: 7, weekly: 0 });
  const ids = await store.list();
  assert.deepEqual(new Set(ids), new Set([within.id, latest.id, future.id]));
  assert.ok(!ids.includes(boundary.id));
  assert.ok(!ids.includes(olderToday.id));
});

test('failed subprocess cannot publish its partial stdout as a valid backup', async () => {
  const { store } = await setup();
  const p = boundedProcess(process.execPath, [
    '-e',
    "process.stdout.write('partial');process.exitCode=1",
  ]);
  p.child.stdin.end();
  const input = Readable.from(
    (async function* () {
      for await (const chunk of p.child.stdout) yield chunk;
      if (!(await p.done)) throw new Error('Dump failed');
    })(),
  );
  await assert.rejects(save(store, { input }));
  assert.deepEqual(await store.list(), []);
});

test('retention caps bucket counts even when rolling windows span calendar boundaries', async () => {
  const { store } = await setup();
  for (let day = 0; day < 35; day++)
    await save(store, { now: new Date(Date.UTC(2026, 10, 9 + day, 13)) });
  const result = await store.retain({
    key,
    now: new Date('2026-12-13T12:00:00Z'),
    daily: 1,
    weekly: 4,
  });
  assert.ok(result.kept <= 5);
  assert.ok(result.kept >= 4);
});

test('quota monitoring respects a reduced configured hard limit', async () => {
  const db = {
    async query() {
      return { rows: [{ bytes: '1024', backlog: 1, failures: 0, daily: 20 }] };
    },
  };
  assert.equal((await databaseDiagnostics(db, 25)).quotaPercent, 80);
  assert.deepEqual(await databaseDiagnostics(db, 0), { database: false });
});

test('API diagnostics fail closed if readiness fails after successful liveness', async () => {
  const { apiDiagnostics } = await import('../monitoring.js');
  let calls = 0;
  const fetcher = async () => {
    if (++calls === 2) throw Error('private connection detail');
    return { ok: true };
  };
  assert.equal(await apiDiagnostics('http://127.0.0.1:13002', fetcher), false);
  assert.equal(
    await apiDiagnostics('http://127.0.0.1:13002', async () => ({ ok: false })),
    false,
  );
  assert.equal(
    await apiDiagnostics('http://127.0.0.1:13002', async () => ({ ok: true })),
    true,
  );
});

test('fresh runner creates a private missing temporary parent and rehearsal directory', async () => {
  const { createRehearsalDirectory } = await import('../backup-safety.js');
  const root = await mkdtemp(join(tmpdir(), 'ef-clean-runner-'));
  await assert.rejects(stat(join(root, '.tmp')), { code: 'ENOENT' });
  const directory = createRehearsalDirectory(root, '0123456789ab');
  assert.equal(directory, join(root, '.tmp', 'backup-rehearsal-0123456789ab'));
  for (const path of [join(root, '.tmp'), directory]) {
    assert.equal((await stat(path)).mode & 0o777, 0o700);
  }
  assert.throws(() => createRehearsalDirectory(root, '0123456789ab'), {
    code: 'EEXIST',
  });
  const next = createRehearsalDirectory(root, 'abcdef012345');
  assert.notEqual(next, directory);
});

test('rehearsal initialization rejects symlink and writable shared parents', async () => {
  const { createRehearsalDirectory } = await import('../backup-safety.js');
  const { chmod, mkdir } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'ef-unsafe-runner-'));
  const target = await mkdtemp(join(tmpdir(), 'ef-parent-target-'));
  await symlink(target, join(root, '.tmp'));
  assert.throws(() => createRehearsalDirectory(root, '0123456789ab'), /Unsafe/);
  assert.deepEqual(await readdir(target), []);
  await mkdir(join(target, '.tmp'), { mode: 0o700 });
  await chmod(join(target, '.tmp'), 0o777);
  assert.throws(
    () => createRehearsalDirectory(target, '0123456789ab'),
    /Unsafe/,
  );
});

test('backup manifests retain explicit pre-MFA compatibility and reject unknown baselines', async () => {
  const { store } = await setup();
  const legacy = await save(store, { tables: 39 });
  assert.equal((await store.verify(legacy.id, key)).tables, 39);
  await assert.rejects(save(store, { tables: 42 }));
});
