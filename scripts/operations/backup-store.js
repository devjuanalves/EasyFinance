import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  mkdir,
  open,
  readFile,
  readdir,
  lstat,
  rename,
  unlink,
  rmdir,
} from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, Writable } from 'node:stream';
const idPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail = () => new Error('Backup artifact validation failed');
function keys(key) {
  if (!/^[a-f0-9]{64}$/i.test(key ?? '') || new Set(key).size < 8)
    throw new Error('Explicit random 32-byte backup key required');
  return ['encryption', 'manifest'].map((p) =>
    Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(key, 'hex'),
        'easyfinance-backup-v1',
        p,
        32,
      ),
    ),
  );
}
async function regular(path, limit = Infinity) {
  const s = await lstat(path);
  if (!s.isFile() || s.isSymbolicLink() || s.size > limit || s.mode & 0o077)
    throw fail();
  return s;
}
export async function backupStore(root) {
  if (typeof root !== 'string' || !root.trim())
    throw new Error('Explicit backup directory required');
  root = resolve(root);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const s = await lstat(root);
  if (!s.isDirectory() || s.isSymbolicLink() || s.mode & 0o077)
    throw new Error('Private backup directory required');
  const directory = (id) => {
    if (!idPattern.test(id)) throw fail();
    return join(root, id);
  };
  async function locked(work) {
    const lock = await open(join(root, '.backup.lock'), 'wx', 0o600);
    try {
      return await work();
    } finally {
      await lock.close();
      await unlink(join(root, '.backup.lock'));
    }
  }
  async function inspect(id, key) {
    const dir = directory(id),
      ds = await lstat(dir);
    if (!ds.isDirectory() || ds.isSymbolicLink() || ds.mode & 0o077)
      throw fail();
    await regular(join(dir, 'manifest.json'), 16384);
    const envelope = JSON.parse(
      await readFile(join(dir, 'manifest.json'), 'utf8'),
    );
    const [encryption, authentication] = keys(key);
    const { manifest: m, mac } = envelope;
    const expected = createHmac('sha256', authentication)
      .update(JSON.stringify(m))
      .digest();
    if (
      !/^[a-f0-9]{64}$/.test(mac ?? '') ||
      !timingSafeEqual(expected, Buffer.from(mac, 'hex'))
    )
      throw fail();
    if (
      m.version !== 1 ||
      m.id !== id ||
      ![39, 43].includes(m.tables) ||
      m.pgMajor !== 18 ||
      !Number.isSafeInteger(m.bytes) ||
      m.bytes < 1 ||
      !Number.isFinite(Date.parse(m.createdAt)) ||
      !/^[a-f0-9]{24}$/.test(m.nonce) ||
      !/^[a-f0-9]{32}$/.test(m.tag)
    )
      throw fail();
    const file = join(dir, 'dump.enc');
    if ((await regular(file)).size !== m.bytes) throw fail();
    const decipher = () => {
      const d = createDecipheriv(
        'aes-256-gcm',
        encryption,
        Buffer.from(m.nonce, 'hex'),
      );
      d.setAAD(Buffer.from(id));
      d.setAuthTag(Buffer.from(m.tag, 'hex'));
      return d;
    };
    const hash = createHash('sha256');
    await pipeline(
      createReadStream(file),
      new Transform({
        transform(c, _e, cb) {
          hash.update(c);
          cb(null, c);
        },
      }),
      decipher(),
      new Writable({
        write(_c, _e, cb) {
          cb();
        },
      }),
    );
    if (hash.digest('hex') !== m.sha256) throw fail();
    return { manifest: m, file, decipher };
  }
  async function verify(id, key) {
    try {
      return (await inspect(id, key)).manifest;
    } catch {
      throw fail();
    }
  }
  return {
    root,
    locked,
    async create({
      input,
      key,
      schemaHash,
      pgMajor = 18,
      tables = 43,
      signal,
      now = new Date(),
    }) {
      return locked(async () => {
        const [encryption, authentication] = keys(key);
        if (
          !/^[a-f0-9]{64}$/.test(schemaHash) ||
          pgMajor !== 18 ||
          ![39, 43].includes(tables)
        )
          throw new Error('Unsupported database baseline');
        const id = randomUUID(),
          pending = join(root, '.' + id + '.partial'),
          nonce = randomBytes(12),
          start = Date.now();
        await mkdir(pending, { mode: 0o700 });
        try {
          const cipher = createCipheriv('aes-256-gcm', encryption, nonce);
          cipher.setAAD(Buffer.from(id));
          const hash = createHash('sha256');
          let bytes = 0;
          await pipeline(
            input,
            cipher,
            new Transform({
              transform(c, _e, cb) {
                bytes += c.length;
                hash.update(c);
                cb(null, c);
              },
            }),
            createWriteStream(join(pending, 'dump.enc'), {
              flags: 'wx',
              mode: 0o600,
            }),
            { signal },
          );
          if (!bytes) throw fail();
          const manifest = {
            version: 1,
            id,
            createdAt: now.toISOString(),
            pgMajor,
            tables,
            schemaHash,
            bytes,
            durationMs: Date.now() - start,
            nonce: nonce.toString('hex'),
            tag: cipher.getAuthTag().toString('hex'),
            sha256: hash.digest('hex'),
          };
          const mac = createHmac('sha256', authentication)
            .update(JSON.stringify(manifest))
            .digest('hex');
          const f = await open(join(pending, 'manifest.json'), 'wx', 0o600);
          try {
            await f.writeFile(JSON.stringify({ manifest, mac }));
            await f.sync();
          } finally {
            await f.close();
          }
          const dump = await open(join(pending, 'dump.enc'), 'r');
          try {
            await dump.sync();
          } finally {
            await dump.close();
          }
          await rename(pending, directory(id));
          return await verify(id, key);
        } catch {
          // Only exact files in this invocation's unique pending directory.
          for (const f of ['dump.enc', 'manifest.json'])
            await unlink(join(pending, f)).catch(() => {});
          await rmdir(pending).catch(() => {});
          throw new Error('Backup creation failed');
        }
      });
    },
    verify,
    async recordRehearsal(id, key, now = new Date()) {
      return locked(async () => {
        await verify(id, key);
        const record = {
          id,
          verifiedAt: now.toISOString(),
          financialTests: 31,
        };
        const mac = createHmac('sha256', keys(key)[1])
          .update(JSON.stringify(record))
          .digest('hex');
        const pending = join(root, '.rehearsal-' + randomUUID());
        const f = await open(pending, 'wx', 0o600);
        try {
          await f.writeFile(JSON.stringify({ record, mac }));
          await f.sync();
        } finally {
          await f.close();
        }
        await rename(pending, join(root, '.rehearsal.json'));
      });
    },
    async rehearsal(key) {
      const f = join(root, '.rehearsal.json');
      try {
        await regular(f, 4096);
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw fail();
      }
      const { record, mac } = JSON.parse(await readFile(f, 'utf8'));
      const expected = createHmac('sha256', keys(key)[1])
        .update(JSON.stringify(record))
        .digest();
      if (
        !/^[a-f0-9]{64}$/.test(mac ?? '') ||
        !timingSafeEqual(expected, Buffer.from(mac, 'hex')) ||
        !Number.isFinite(Date.parse(record.verifiedAt))
      )
        throw fail();
      return record;
    },
    async restoreStream(id, key, destination, { signal } = {}) {
      // Complete authentication BEFORE any plaintext reaches pg_restore; no plaintext disk file.
      try {
        const a = await inspect(id, key);
        await pipeline(createReadStream(a.file), a.decipher(), destination, {
          signal,
        });
        return a.manifest;
      } catch {
        destination.destroy();
        throw fail();
      }
    },
    async list() {
      return (await readdir(root)).filter((id) => idPattern.test(id));
    },
    async retain({ key, daily = 7, weekly = 4, now = new Date() }) {
      if (
        !Number.isInteger(daily) ||
        daily < 1 ||
        daily > 365 ||
        !Number.isInteger(weekly) ||
        weekly < 0 ||
        weekly > 52
      )
        throw new Error('Invalid retention policy');
      return locked(async () => {
        const valid = [],
          invalid = [];
        for (const id of await readdir(root))
          if (idPattern.test(id)) {
            try {
              valid.push(await verify(id, key));
            } catch {
              invalid.push(id);
            }
          }
        valid.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        const keep = new Set(valid.slice(0, 1).map((x) => x.id)),
          days = new Set(),
          weeks = new Set();
        for (const m of valid) {
          const age = now - Date.parse(m.createdAt);
          if (age < 0) {
            keep.add(m.id);
            continue;
          }
          const day = m.createdAt.slice(0, 10),
            week = Math.floor(Date.parse(m.createdAt) / 604800000);
          if (age < daily * 86400000 && days.size < daily && !days.has(day)) {
            keep.add(m.id);
            days.add(day);
          }
          if (
            age < weekly * 604800000 &&
            weeks.size < weekly &&
            !weeks.has(week)
          ) {
            keep.add(m.id);
            weeks.add(week);
          }
        }
        let deleted = 0;
        for (const m of valid)
          if (!keep.has(m.id)) {
            const dir = directory(m.id);
            const names = await readdir(dir);
            if (
              names.length !== 2 ||
              !names.includes('dump.enc') ||
              !names.includes('manifest.json')
            )
              continue;
            await unlink(join(dir, 'manifest.json'));
            await unlink(join(dir, 'dump.enc'));
            await rmdir(dir);
            deleted++;
          }
        return {
          verified: valid.length,
          kept: keep.size,
          deleted,
          invalid: invalid.length,
        };
      });
    },
  };
}
// Future adapter: putIfAbsent(id, encrypted stream, authenticated manifest), head,
// get, list, delete; server-side checksums, private ACL, TLS, immutable retention.
export const disabledStorage = Object.freeze({
  async putIfAbsent() {
    throw new Error('External backup storage disabled');
  },
});
export async function publishBackup(adapter, record) {
  try {
    const receipt = await adapter.putIfAbsent(record);
    if (receipt?.acknowledged !== true) throw fail();
    return { stored: true };
  } catch {
    throw new Error('Backup storage failed');
  }
}
