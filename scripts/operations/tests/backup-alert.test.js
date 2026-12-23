import test from 'node:test';
import assert from 'node:assert/strict';
import { backupAlert } from '../../beta/backup-alert.js';
const config = {
  BACKUP_ALERTS_APPROVED: 'yes',
  BACKUP_ALERT_URL: 'https://alerts.example.test/backup',
  BACKUP_ALERT_TOKEN: 'fictional-only',
};
test('backup alert sends bounded allowlisted payload to approved receiver', async () => {
  await backupAlert(config, 'backup_failed', async (url, options) => {
    assert.equal(url.hostname, 'alerts.example.test');
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.deepEqual(Object.keys(body).sort(), [
      'event',
      'service',
      'timestamp',
    ]);
    return { ok: true };
  });
});
test('unapproved alert cannot contact receiver', async () => {
  await assert.rejects(
    backupAlert(
      { ...config, BACKUP_ALERTS_APPROVED: 'no' },
      'backup_failed',
      () => assert.fail('no network'),
    ),
  );
});
test('rejected alert acknowledgement fails', async () => {
  await assert.rejects(
    backupAlert(config, 'backup_failed', async () => ({ ok: false })),
  );
});
