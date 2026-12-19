import pg from 'pg';
import { spawn, execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rehearsalTarget } from './backup-safety.js';
import { disposableDatabaseUrl } from '../../database/scripts/safety.js';
export const schemaIdentity = () =>
  createHash('sha256')
    .update(readFileSync('scripts/ci/database-baseline.json'))
    .digest('hex');
export function toolEnvironment(url, source = process.env) {
  return {
    PATH: source.PATH,
    HOME: source.HOME,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGCONNECT_TIMEOUT: '5',
    PGOPTIONS: '-c statement_timeout=120000',
    PGSSLMODE: 'disable',
  };
}
export function boundedProcess(
  command,
  args,
  { env, timeoutMs = 120000, signal } = {},
) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000)
    throw new Error('Invalid operation deadline');
  const child = spawn(command, args, {
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let closed = false,
    failed = false,
    killTimer;
  const stop = () => {
    if (closed || failed) return;
    failed = true;
    child.kill('SIGTERM');
    killTimer = setTimeout(() => child.kill('SIGKILL'), 1000).unref();
  };
  const timer = setTimeout(stop, timeoutMs);
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
  const done = new Promise((resolve) => {
    child.once('error', () => {
      failed = true;
    });
    child.once('close', (code) => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', stop);
      resolve(code === 0 && !failed);
    });
  });
  return { child, done, stop };
}
function binary(name, source) {
  return source.PG_BIN ? join(source.PG_BIN, name) : name;
}
export function assertTools(source = process.env) {
  for (const name of ['pg_dump', 'pg_restore']) {
    const v = execFileSync(binary(name, source), ['--version'], {
      encoding: 'utf8',
      timeout: 5000,
    });
    if (!/\(PostgreSQL\) 18\./.test(v))
      throw new Error('PostgreSQL 18 tools required');
  }
}
export async function dumpEncrypted({
  store,
  key,
  source = process.env,
  signal,
}) {
  const url = new URL(disposableDatabaseUrl(source));
  if (
    source.EASYFINANCE_BACKUP_REHEARSAL !== 'yes' ||
    !/^\/easyfinance_test_disposable_backup[a-f0-9]{12}$/.test(url.pathname)
  )
    throw new Error('Only freshly created fictional rehearsal sources enabled');
  assertTools(source);
  const db = new pg.Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  let proc;
  try {
    await db.connect();
    const r = (
      await db.query(
        "SELECT current_database() AS name, current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations') AS tables,pg_try_advisory_lock(101048,1) AS locked",
      )
    ).rows[0];
    if (
      r.name !== url.pathname.slice(1) ||
      r.version < 180000 ||
      r.version >= 190000 ||
      ![39, 43].includes(r.tables) ||
      !r.locked
    )
      throw new Error('Backup source verification failed');
    const role = (
      await db.query(
        "SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,has_schema_privilege(current_user,'public','CREATE') AS ddl FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (Object.values(role).some(Boolean))
      throw new Error('Restricted backup role required');
    proc = boundedProcess(
      binary('pg_dump', source),
      ['--format=custom', '--no-owner', '--no-acl', '--lock-wait-timeout=5000'],
      { env: toolEnvironment(url, source), signal },
    );
    proc.child.stdin.end();
    const input = Readable.from(
      (async function* () {
        for await (const c of proc.child.stdout) yield c;
        if (!(await proc.done)) throw new Error('Dump failed');
      })(),
    );
    return await store.create({
      input,
      key,
      schemaHash: schemaIdentity(),
      signal,
    });
  } catch {
    throw new Error('PostgreSQL backup failed');
  } finally {
    proc?.stop();
    if (proc) await proc.done;
    await db.end();
  }
}
// Only creates a new random database on an explicitly acknowledged CI cluster.
// No target database argument, --clean, DROP, reset or overwrite path exists.
export async function restoreFresh({
  store,
  id,
  key,
  source = process.env,
  signal,
}) {
  const url = rehearsalTarget(source);
  assertTools(source);
  const manifest = await store.verify(id, key);
  if (manifest.schemaHash !== schemaIdentity())
    throw new Error('Restore schema baseline mismatch');
  const admin = new pg.Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  let proc;
  const name =
    'easyfinance_test_disposable_restore' + randomBytes(6).toString('hex');
  try {
    await admin.connect();
    const r = (
      await admin.query(
        'SELECT current_database() AS name,current_user AS role',
      )
    ).rows[0];
    if (r.name !== 'easyfinance_test_disposable_ci' || r.role !== 'postgres')
      throw new Error('Restore cluster identity mismatch');
    await admin.query(`CREATE DATABASE "${name}"`);
    const target = new URL(url);
    target.pathname = '/' + name;
    proc = boundedProcess(
      binary('pg_restore', source),
      [
        '--exit-on-error',
        '--single-transaction',
        '--no-owner',
        '--no-acl',
        '--dbname',
        name,
      ],
      { env: toolEnvironment(target, source), signal },
    );
    proc.child.stdout.resume();
    await store.restoreStream(id, key, proc.child.stdin, { signal });
    if (!(await proc.done)) throw new Error('Restore failed');
    const db = new pg.Client({ connectionString: target.toString() });
    await db.connect();
    try {
      const n = (
        await db.query(
          "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations'",
        )
      ).rows[0].n;
      if (n !== manifest.tables) throw new Error('Incomplete restore');
    } finally {
      await db.end();
    }
    return { name, manifest };
  } catch {
    throw new Error('Isolated restore failed; no existing database modified');
  } finally {
    proc?.stop();
    if (proc) await proc.done;
    await admin.end();
  }
}
