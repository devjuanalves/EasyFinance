// Explicit fictional-source command only; deployment schedules remain disabled.
import 'dotenv/config';
import { backupStore } from './backup-store.js';
import { dumpEncrypted } from './postgres-backup.js';
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
try {
  if (!process.env.BACKUP_DIRECTORY)
    throw new Error('Backup destination required');
  const store = await backupStore(process.env.BACKUP_DIRECTORY);
  const key = process.env.BACKUP_KEY_HEX;
  const m = await dumpEncrypted({ store, key, signal: controller.signal });
  const retention = await store.retain({
    key,
    daily: Number(process.env.BACKUP_DAILY_POINTS ?? 7),
    weekly: Number(process.env.BACKUP_WEEKLY_POINTS ?? 4),
  });
  console.log(
    JSON.stringify({
      event: 'backup_verified',
      id: m.id,
      bytes: m.bytes,
      durationMs: m.durationMs,
      retention,
      externalStorage: 'disabled',
    }),
  );
} catch {
  console.error(
    JSON.stringify({
      event: 'backup_failed',
      timestamp: new Date().toISOString(),
    }),
  );
  process.exitCode = 1;
} finally {
  process.removeListener('SIGTERM', stop);
  process.removeListener('SIGINT', stop);
}
