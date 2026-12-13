// Reuse the PostgreSQL 18 service's tools; no host client-version assumption.
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const container = process.env.POSTGRES_SERVICE_ID;
if (
  process.env.GITHUB_ACTIONS !== 'true' ||
  !process.env.GITHUB_ENV ||
  !process.env.RUNNER_TEMP ||
  !/^[a-f0-9]{12,64}$/.test(container ?? '')
)
  throw new Error('GitHub PostgreSQL service required');
const directory = join(process.env.RUNNER_TEMP, 'easyfinance-pg18-tools');
mkdirSync(directory, { mode: 0o700 });
for (const name of ['pg_dump', 'pg_restore']) {
  // -e NAME inherits the secret from the process environment, never argv.
  writeFileSync(
    join(directory, name),
    `#!/bin/sh\nexec docker exec -i -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGCONNECT_TIMEOUT -e PGOPTIONS -e PGSSLMODE ${container} ${name} "$@"\n`,
    { mode: 0o700, flag: 'wx' },
  );
}
appendFileSync(process.env.GITHUB_ENV, `PG_BIN=${directory}\n`);
