import { mkdirSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { disposableDatabaseUrl } from '../../database/scripts/safety.js';
export function rehearsalTarget(source) {
  const url = new URL(disposableDatabaseUrl(source));
  if (
    source.EASYFINANCE_BACKUP_REHEARSAL !== 'yes' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/easyfinance_test_disposable_ci' ||
    url.username !== 'postgres'
  )
    throw new Error(
      'Backup rehearsal requires the isolated CI cluster and explicit acknowledgement.',
    );
  return url;
}

// Create the shared parent first, but keep each rehearsal directory exclusive.
export function createRehearsalDirectory(root, suffix) {
  if (!/^[a-f0-9]{12}$/.test(suffix))
    throw new Error('Invalid rehearsal suffix');
  const parent = resolve(root, '.tmp');
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const info = lstatSync(parent);
  if (!info.isDirectory() || info.isSymbolicLink() || info.mode & 0o022)
    throw new Error('Unsafe rehearsal temporary parent');
  const directory = join(parent, `backup-rehearsal-${suffix}`);
  mkdirSync(directory, { mode: 0o700 });
  return directory;
}
