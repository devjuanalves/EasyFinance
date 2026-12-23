// Deliberate one-shot operator entrypoint, never the ordinary API entrypoint.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const expected = {
  project: 'e6809df6-5ac8-4345-9324-947335b12527',
  environment: '19104a2b-6bac-451f-a5da-94f6ea526430',
  service: '8a214d43-579f-4243-bb0e-58476adfc66a',
  host: 'easyfinance-postgres.railway.internal',
  database: 'easyfinance_beta',
};
let directory;
try {
  const source = process.env;
  const url = new URL(source.DATABASE_URL);
  if (
    source.RAILWAY_PROJECT_ID !== expected.project ||
    source.RAILWAY_ENVIRONMENT_ID !== expected.environment ||
    source.RAILWAY_SERVICE_ID !== expected.service ||
    source.BETA_MIGRATION_APPROVED !== 'yes' ||
    url.hostname !== expected.host ||
    url.pathname !== '/' + expected.database ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.search ||
    url.hash ||
    !source.DATABASE_CA_PEM
  )
    throw new Error('Unapproved migration target');
  directory = mkdtempSync(join(tmpdir(), 'easyfinance-beta-migration-'));
  const ca = join(directory, 'root.crt');
  writeFileSync(ca, source.DATABASE_CA_PEM, { mode: 0o600 });
  url.searchParams.set('sslmode', 'verify-full');
  url.searchParams.set('sslrootcert', ca);
  const result = spawnSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      env: { ...source, DATABASE_URL: url.toString() },
      encoding: 'utf8',
      timeout: 120000,
    },
  );
  // Do not forward raw driver diagnostics or connection URLs.
  if (result.status !== 0) throw new Error('Migration failed');
  console.log('Approved beta migrations applied successfully.');
} catch {
  console.error(
    'Beta migration failed; inspect target, CA and migration state privately.',
  );
  process.exitCode = 1;
} finally {
  if (directory) rmSync(directory, { recursive: true, force: true });
}
