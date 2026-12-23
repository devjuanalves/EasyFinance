import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { backupStore } from '../backup-store.js';
import { publishVerified } from '../../beta/r2-backup.js';
import { backupConfig } from '../../beta/backup-config.js';
const key = randomBytes(32).toString('hex');
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'ef-r2-test-'));
  const store = await backupStore(join(root, 'source'));
  const manifest = await store.create({
    input: Readable.from(['fictional snapshot']),
    key,
    schemaHash: 'a'.repeat(64),
  });
  return {
    store,
    manifest,
    key,
    verifyRoot: join(root, 'verify'),
    config: { bucket: 'fictional', prefix: 'beta/test/daily/' },
  };
}
function fake(corrupt = false) {
  const objects = new Map();
  return {
    objects,
    async send(command) {
      const x = command.input;
      if (command.constructor.name === 'PutObjectCommand') {
        assert.equal(x.IfNoneMatch, '*');
        assert.ok(!objects.has(x.Key));
        const parts = [];
        for await (const c of x.Body)
          parts.push(typeof c === 'number' ? Buffer.from([c]) : Buffer.from(c));
        objects.set(x.Key, Buffer.concat(parts));
        return {};
      }
      let b = Buffer.from(objects.get(x.Key));
      if (corrupt && x.Key.endsWith('dump.enc')) b[0] ^= 1;
      return { Body: Readable.from([b]) };
    },
  };
}
test('R2 publishes only encrypted artifacts and authenticates downloaded copy', async () => {
  const f = await fixture(),
    client = fake();
  const r = await publishVerified({ ...f, client });
  assert.equal(r.verified, true);
  const keys = [...client.objects.keys()];
  assert.ok(keys[1].endsWith('manifest.json'));
  assert.ok(
    !client.objects.get(keys[0]).includes(Buffer.from('fictional snapshot')),
  );
  assert.equal(
    JSON.parse(await readFile(join(f.store.root, 'remote-receipt.json')))
      .verified,
    true,
  );
});
test('R2 corruption cannot produce success receipt', async () => {
  const f = await fixture();
  await assert.rejects(publishVerified({ ...f, client: fake(true) }));
  await assert.rejects(readFile(join(f.store.root, 'remote-receipt.json')));
});
test('R2 transport failure does not report uploaded backup', async () => {
  const f = await fixture();
  await assert.rejects(
    publishVerified({
      ...f,
      client: {
        async send() {
          throw new Error('unavailable');
        },
      },
    }),
  );
});
test('backup configuration rejects local/developer targets and absent approval', () => {
  assert.throws(() =>
    backupConfig({
      BACKUP_DATABASE_URL:
        'postgresql://postgres@127.0.0.1:5432/easyfinance_beta',
    }),
  );
  assert.throws(() => backupConfig({}));
});
