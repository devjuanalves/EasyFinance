// One-shot local operator diagnostics; no public endpoint, alert sender or scheduler.
import 'dotenv/config';
import pg from 'pg';
import { readFile, lstat } from 'node:fs/promises';
import { dispatchLocal } from './alert-state.js';
import { logSignals } from './log-signals.js';
import { backupStore } from './backup-store.js';
import {
  apiDiagnostics,
  backupDiagnostics,
  databaseDiagnostics,
  evaluateHealth,
} from './monitoring.js';
import { disposableDatabaseUrl } from '../../database/scripts/safety.js';
async function boundedRead(path, limit) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > limit)
    throw new Error('Invalid input file');
  const value = await readFile(path, 'utf8');
  if (Buffer.byteLength(value) > limit) throw new Error('Input too large');
  return value;
}
let db;
try {
  if (process.env.EASYFINANCE_OPERATIONS_TEST !== 'yes')
    throw new Error('Isolated diagnostics acknowledgement required');
  const url = disposableDatabaseUrl();
  const base = new URL(process.env.OPERATIONS_API_ORIGIN);
  if (
    !['127.0.0.1', 'localhost'].includes(base.hostname) ||
    base.protocol !== 'http:' ||
    base.pathname !== '/' ||
    base.username ||
    base.password ||
    base.search
  )
    throw new Error('Local API target required');
  db = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
  });
  let database = { database: false };
  try {
    await db.connect();
    database = await databaseDiagnostics(
      db,
      Number(process.env.EMAIL_DAILY_HARD_LIMIT ?? 100),
    );
  } catch {
    /* safe unavailable result */
  }
  const api = await apiDiagnostics(base);
  const store = await backupStore(process.env.BACKUP_DIRECTORY);
  const backup = await backupDiagnostics(store, process.env.BACKUP_KEY_HEX);
  // Optional operator input is allowlisted by evaluateHealth, never logged verbatim.
  const observed = process.env.OPERATIONS_SAMPLE_FILE
    ? JSON.parse(await boundedRead(process.env.OPERATIONS_SAMPLE_FILE, 16384))
    : {};
  const logs = process.env.OPERATIONS_LOG_FILE
    ? logSignals(await boundedRead(process.env.OPERATIONS_LOG_FILE, 1048576))
    : {};
  const sample = { ...observed, ...logs, ...database, ...backup, api };
  sample.restoreFailed =
    logs.restoreFailed === true || backup.restoreFailed === true;
  if (
    !Number.isFinite(observed.storagePercent) &&
    Number.isFinite(observed.storageCapacityBytes) &&
    observed.storageCapacityBytes > 0
  )
    sample.storagePercent =
      (database.databaseBytes / observed.storageCapacityBytes) * 100;
  const alerts = evaluateHealth(sample);
  const dispatch = await dispatchLocal(store, alerts);
  console.log(
    JSON.stringify({
      event: 'operations_diagnostics',
      alerts,
      dispatch,
      externalAlerts: 'disabled',
    }),
  );
  if (alerts.length) process.exitCode = 2;
} catch {
  console.error(JSON.stringify({ event: 'operations_diagnostics_failed' }));
  process.exitCode = 1;
} finally {
  await db?.end();
}
