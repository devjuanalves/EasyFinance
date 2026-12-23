import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { backupStore } from '../operations/backup-store.js';
export function r2Client(config, source) {
  return new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    forcePathStyle: true,
    maxAttempts: 3,
    credentials: {
      accessKeyId: source.R2_ACCESS_KEY_ID,
      secretAccessKey: source.R2_SECRET_ACCESS_KEY,
    },
  });
}
// Manifest is the commit marker. Always read back and authenticate both objects.
export async function publishVerified({
  client,
  config,
  store,
  manifest,
  key,
  verifyRoot,
  signal,
}) {
  const id = manifest.id;
  await store.verify(id, key);
  const prefix = config.prefix + id + '/';
  for (const name of ['dump.enc', 'manifest.json']) {
    const file = join(store.root, id, name);
    const body =
      name === 'dump.enc' ? createReadStream(file) : await readFile(file);
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: prefix + name,
          Body: body,
          IfNoneMatch: '*',
          ContentType: 'application/octet-stream',
        }),
        { abortSignal: signal },
      );
    } finally {
      if (name === 'dump.enc') body.destroy();
    }
  }
  const remote = await backupStore(verifyRoot);
  await mkdir(join(remote.root, id), { mode: 0o700 });
  for (const name of ['manifest.json', 'dump.enc']) {
    const response = await client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: prefix + name }),
      { abortSignal: signal },
    );
    const limit = name === 'dump.enc' ? manifest.bytes : 16384;
    let size = 0;
    const bound = new Transform({
      transform(chunk, _enc, cb) {
        size += chunk.length;
        cb(size > limit ? new Error('Remote artifact too large') : null, chunk);
      },
    });
    const file = await open(join(remote.root, id, name), 'wx', 0o600);
    try {
      await pipeline(response.Body, bound, file.createWriteStream(), {
        signal,
      });
    } finally {
      await file.close();
    }
  }
  await remote.verify(id, key);
  await writeFile(
    join(store.root, 'remote-receipt.json'),
    JSON.stringify({ id, verified: true }),
    { mode: 0o600 },
  );
  return { id, verified: true };
}
