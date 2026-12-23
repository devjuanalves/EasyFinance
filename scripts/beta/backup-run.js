// Separate cron entrypoint. Never imported by the web process; no dotenv fallback.
import pg from 'pg';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { backupConfig } from './backup-config.js';
import { backupAlert } from './backup-alert.js';
import { r2Client, publishVerified } from './r2-backup.js';
import { backupStore } from '../operations/backup-store.js';
import {
  boundedProcess,
  assertTools,
  schemaIdentity,
} from '../operations/postgres-backup.js';
const abort = new AbortController();
const stop = () => abort.abort();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
const timer = setTimeout(stop, 540000);
let root, db, proc, client;
try {
  const s = process.env,
    c = backupConfig(s),
    u = c.url;
  assertTools(s);
  root = await mkdtemp(join(tmpdir(), 'easyfinance-beta-backup-'));
  const ca = join(root, 'ca.pem');
  await writeFile(ca, s.DATABASE_CA_PEM, { mode: 0o600 });
  db = new pg.Client({
    connectionString: u.toString(),
    ssl: { ca: s.DATABASE_CA_PEM, rejectUnauthorized: true },
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  await db.connect();
  const r = (
    await db.query(
      "SELECT current_database() AS name,current_user AS role,current_setting('server_version_num')::int AS version,(SELECT count(*)::int FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations') AS tables,pg_try_advisory_lock(1111,2) AS locked",
    )
  ).rows[0];
  if (
    r.name !== 'easyfinance_beta' ||
    r.role !== 'easyfinance_beta_backup' ||
    r.version < 180000 ||
    r.version >= 190000 ||
    r.tables !== 43 ||
    !r.locked
  )
    throw new Error('Source mismatch');
  const role = (
    await db.query(
      "SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,has_schema_privilege(current_user,'public','CREATE') AS ddl FROM pg_roles WHERE rolname=current_user",
    )
  ).rows[0];
  if (Object.values(role).some(Boolean))
    throw new Error('Backup role too privileged');
  const writes = (
    await db.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public' AND has_table_privilege(current_user,format('%I.%I',schemaname,tablename),'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')",
    )
  ).rows[0].n;
  if (writes) throw new Error('Backup role has writable grants');
  proc = boundedProcess(
    'pg_dump',
    ['--format=custom', '--no-owner', '--no-acl', '--lock-wait-timeout=5000'],
    {
      signal: abort.signal,
      timeoutMs: 300000,
      env: {
        PATH: s.PATH,
        PGHOST: u.hostname,
        PGPORT: '5432',
        PGUSER: u.username,
        PGPASSWORD: decodeURIComponent(u.password),
        PGDATABASE: 'easyfinance_beta',
        PGSSLMODE: 'verify-full',
        PGSSLROOTCERT: ca,
        PGCONNECT_TIMEOUT: '5',
        PGOPTIONS:
          '-c default_transaction_read_only=on -c statement_timeout=300000',
      },
    },
  );
  proc.child.stdin.end();
  const input = Readable.from(
    (async function* () {
      let bytes = 0;
      for await (const chunk of proc.child.stdout) {
        bytes += chunk.length;
        if (bytes > 256 * 1024 * 1024)
          throw new Error('Backup exceeds approved size');
        yield chunk;
      }
      if (!(await proc.done)) throw new Error('Dump failed');
    })(),
  );
  const store = await backupStore(join(root, 'encrypted'));
  const manifest = await store.create({
    input,
    key: s.BACKUP_KEY_HEX,
    schemaHash: schemaIdentity(),
    signal: abort.signal,
  });
  client = r2Client(c, s);
  await publishVerified({
    client,
    config: c,
    store,
    manifest,
    key: s.BACKUP_KEY_HEX,
    verifyRoot: join(root, 'readback'),
    signal: abort.signal,
  });
  console.log(
    JSON.stringify({
      event: 'backup_remote_verified',
      id: manifest.id,
      bytes: manifest.bytes,
      keyId: s.BACKUP_KEY_ID,
    }),
  );
  await backupAlert(s, 'backup_remote_verified');
} catch {
  console.error(
    JSON.stringify({
      event: 'backup_failed',
      timestamp: new Date().toISOString(),
    }),
  );
  process.exitCode = 1;
  try {
    await backupAlert(process.env, 'backup_failed');
  } catch {
    console.error(JSON.stringify({ event: 'backup_alert_failed' }));
  }
} finally {
  clearTimeout(timer);
  proc?.stop();
  if (proc) await proc.done;
  await db?.end();
  client?.destroy();
  if (root) await rm(root, { recursive: true, force: true });
  process.removeListener('SIGTERM', stop);
  process.removeListener('SIGINT', stop);
}
