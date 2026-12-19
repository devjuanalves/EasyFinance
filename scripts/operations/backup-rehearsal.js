import {
  mfaCipher,
  secret as mfaSecret,
} from '../../apps/api/src/security/mfa.js';
// Creates two NEW databases; never dumps, resets or restores the configured database.
import 'dotenv/config';
import pg from 'pg';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { payloadCipher } from '../../apps/api/src/notifications/crypto.js';
import { rehearsalTarget, createRehearsalDirectory } from './backup-safety.js';
import { backupStore } from './backup-store.js';
import { dumpEncrypted, restoreFresh } from './postgres-backup.js';
import { databaseDiagnostics } from './monitoring.js';
import {
  createRuntimeClient,
  diagnoseRuntime,
} from '../../apps/api/src/db/runtime.js';
const url = rehearsalTarget(process.env);
const suffix = randomBytes(6).toString('hex');
const sourceName = `easyfinance_test_disposable_backup${suffix}`;
let restoreName;
const directory = createRehearsalDirectory(process.cwd(), suffix);
const admin = new pg.Client({ connectionString: url.toString() });
const run = (command, args, env) => {
  const result = spawnSync(command, args, {
    env,
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(
      'Backup rehearsal subprocess failed; no credentials or raw process output emitted.',
    );
  return result.stdout;
};
const databaseUrl = (name) => {
  const copy = new URL(url);
  copy.pathname = '/' + name;
  return copy.toString();
};
const snapshot = async (name) => {
  const db = new pg.Client({ connectionString: databaseUrl(name) });
  await db.connect();
  try {
    const tables = (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    const counts = {},
      dataHashes = {};
    for (const { tablename } of tables) {
      if (!/^[a-z_]+$/.test(tablename))
        throw new Error('Unexpected table name');
      counts[tablename] = (
        await db.query(`SELECT count(*)::int AS n FROM "${tablename}"`)
      ).rows[0].n;
      const rows = (
        await db.query(
          `SELECT * FROM "${tablename}" ORDER BY "${tablename === 'identity_rate_buckets' ? 'key' : 'id'}"`,
        )
      ).rows;
      dataHashes[tablename] = createHash('sha256')
        .update(JSON.stringify(rows))
        .digest('hex');
    }
    const constraints = (
      await db.query(
        "SELECT contype, count(*)::int AS n FROM pg_constraint WHERE connamespace='public'::regnamespace GROUP BY contype ORDER BY contype",
      )
    ).rows;
    const invalid = (
      await db.query(
        "SELECT count(*)::int AS n FROM users WHERE email NOT LIKE '%@example.test' OR password_hash IS NOT NULL",
      )
    ).rows[0].n;
    if (invalid || counts.users !== 1 || tables.length !== 44)
      throw new Error('Fictional fixture or table verification failed.');
    const definitions = (
      await db.query(
        "SELECT conname AS name, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY conname",
      )
    ).rows;
    const triggers = (
      await db.query(
        "SELECT tgname AS name, pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal ORDER BY tgname",
      )
    ).rows;
    return { counts, dataHashes, constraints, definitions, triggers };
  } finally {
    await db.end();
  }
};
try {
  await admin.connect();
  const identity = (
    await admin.query('SELECT current_database() AS name, current_user AS role')
  ).rows[0];
  if (
    identity.name !== 'easyfinance_test_disposable_ci' ||
    identity.role !== 'postgres'
  )
    throw new Error('Unexpected cluster identity');
  // CREATE without IF NOT EXISTS fails safely on a collision. No DROP or --clean.
  await admin.query(`CREATE DATABASE "${sourceName}"`);
  const env = { ...process.env, DATABASE_URL: databaseUrl(sourceName) };
  run(process.execPath, ['database/scripts/prisma.js', 'deploy'], env);
  run(process.execPath, ['database/prisma/seed.js'], env);
  // A real encrypted fictional payload verifies more than an empty outbox table.
  const cipher = payloadCipher({
    outboxKeyId: 'rehearsal',
    outboxKeys: { rehearsal: randomBytes(32).toString('hex') },
  });
  const source = new pg.Client({ connectionString: databaseUrl(sourceName) });
  await source.connect();
  const mfaKeys = {
    MFA_KEY_ID: 'rehearsal',
    MFA_KEYS_JSON: JSON.stringify({
      rehearsal: randomBytes(32).toString('hex'),
    }),
  };
  const mfaValue = mfaSecret(),
    mfaId = randomUUID();
  let message;
  const payload = {
    email: 'backup@example.test',
    token: randomBytes(32).toString('hex'),
  };
  try {
    const user = (await source.query('SELECT id FROM users LIMIT 1')).rows[0];
    message = {
      id: randomUUID(),
      userId: user.id,
      resetTokenId: randomUUID(),
      type: 'reset',
      expiresAt: new Date(Date.now() + 900000),
    };
    const sealed = cipher.seal(message, payload);
    await source.query('BEGIN');
    await source.query(
      'INSERT INTO password_reset_tokens(id,updated_at,token_hash,expires_at,user_id) VALUES($1,CURRENT_TIMESTAMP,$2,$3,$4)',
      [
        message.resetTokenId,
        createHash('sha256')
          .update('reset:' + payload.token)
          .digest('hex'),
        message.expiresAt,
        user.id,
      ],
    );
    await source.query(
      'INSERT INTO notification_outbox(id,user_id,reset_token_id,type,expires_at,key_id,nonce,ciphertext,tag) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [
        message.id,
        message.userId,
        message.resetTokenId,
        message.type,
        message.expiresAt,
        sealed.keyId,
        sealed.nonce,
        sealed.ciphertext,
        sealed.tag,
      ],
    );
    await source.query(
      'INSERT INTO mfa_factors(id,user_id,version,active) VALUES($1,$2,1,$3)',
      [mfaId, user.id, mfaCipher(mfaKeys).seal(mfaId, 'active', mfaValue)],
    );
    await source.query('COMMIT');
  } finally {
    await source.end();
  }
  const before = await snapshot(sourceName);
  const backupRole = `ef_backup_${suffix}`,
    backupPassword = randomBytes(32).toString('hex');
  await admin.query(
    `CREATE ROLE "${backupRole}" LOGIN PASSWORD '${backupPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
  );
  const backupGrants = new pg.Client({
    connectionString: databaseUrl(sourceName),
  });
  await backupGrants.connect();
  try {
    await backupGrants.query(
      `GRANT CONNECT ON DATABASE "${sourceName}" TO "${backupRole}"`,
    );
    await backupGrants.query(`GRANT USAGE ON SCHEMA public TO "${backupRole}"`);
    await backupGrants.query(
      `GRANT SELECT ON ALL TABLES IN SCHEMA public TO "${backupRole}"`,
    );
    await backupGrants.query(
      `GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO "${backupRole}"`,
    );
  } finally {
    await backupGrants.end();
  }
  const backupUrl = new URL(databaseUrl(sourceName));
  backupUrl.username = backupRole;
  backupUrl.password = backupPassword;
  const backupKey = randomBytes(32).toString('hex');
  const store = await backupStore(join(directory, 'encrypted'));
  const manifest = await dumpEncrypted({
    store,
    key: backupKey,
    source: { ...process.env, DATABASE_URL: backupUrl.toString() },
  });
  const recovery = await restoreFresh({
    store,
    id: manifest.id,
    key: backupKey,
    source: process.env,
  });
  restoreName = recovery.name;
  const restored = new pg.Client({
    connectionString: databaseUrl(restoreName),
  });
  await restored.connect();
  try {
    const r = (
      await restored.query(
        'SELECT key_id,nonce,ciphertext,tag FROM notification_outbox WHERE id=$1',
        [message.id],
      )
    ).rows[0];
    if (
      JSON.stringify(cipher.open({ ...message, ...r, keyId: r.key_id })) !==
      JSON.stringify(payload)
    )
      throw new Error('Restored encrypted payload mismatch');
    const factor = (
      await restored.query('SELECT active FROM mfa_factors WHERE id=$1', [
        mfaId,
      ])
    ).rows[0];
    if (mfaCipher(mfaKeys).open(mfaId, 'active', factor.active) !== mfaValue)
      throw new Error('Restored MFA payload mismatch');
  } finally {
    await restored.end();
  }
  const probeRole = `ef_recovery_${suffix}`;
  const probePassword = randomBytes(32).toString('hex');
  await admin.query(
    `CREATE ROLE "${probeRole}" LOGIN PASSWORD '${probePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
  );
  const grants = new pg.Client({ connectionString: databaseUrl(restoreName) });
  await grants.connect();
  try {
    await grants.query(
      `GRANT CONNECT ON DATABASE "${restoreName}" TO "${probeRole}"`,
    );
    await grants.query(`GRANT USAGE ON SCHEMA public TO "${probeRole}"`);
    await grants.query(
      `GRANT SELECT ON financial_accounts, notification_outbox, notification_provider_budget TO "${probeRole}"`,
    );
    const metrics = await databaseDiagnostics(grants);
    if (!metrics.database || metrics.backlog !== 1)
      throw new Error('Restored diagnostics failed');
  } finally {
    await grants.end();
  }
  const runtimeUrl = new URL(databaseUrl(restoreName));
  runtimeUrl.username = probeRole;
  runtimeUrl.password = probePassword;
  const runtime = createRuntimeClient({
    ...process.env,
    API_DATABASE_URL: runtimeUrl.toString(),
  });
  try {
    await diagnoseRuntime(runtime);
    await runtime.$queryRaw`SELECT count(*) FROM financial_accounts`;
  } finally {
    await runtime.$disconnect();
  }
  const after = await snapshot(restoreName);
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw new Error('Restore comparison failed');
  const integrity = run(
    process.execPath,
    ['--test', 'database/tests/integration.test.js'],
    { ...process.env, DATABASE_URL: databaseUrl(restoreName) },
  );
  writeFileSync(join(directory, 'restored-integrity-tests.txt'), integrity, {
    mode: 0o600,
  });
  await store.recordRehearsal(manifest.id, backupKey);
  const evidence = {
    sourceName,
    restoreName,
    backup: manifest,
    ...after,
  };
  writeFileSync(
    join(directory, 'verification.json'),
    JSON.stringify(evidence, null, 2) + '\n',
    { mode: 0o600 },
  );
  console.log(
    'Encrypted fictional backup/restore and restricted Prisma connection passed: distinct fresh databases, 34 original plus 3 identity tables, 1 outbox, 1 provider budget and 4 MFA tables, all row counts and constraint counts match. Evidence:',
    directory,
  );
} catch {
  console.error(
    JSON.stringify({
      event: 'restore_failed',
      timestamp: new Date().toISOString(),
    }),
  );
  console.error(
    'Backup rehearsal failed; fresh databases retained for local inspection. No existing database reset.',
  );
  process.exitCode = 1;
} finally {
  await admin.end();
}
