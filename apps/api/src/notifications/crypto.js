import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
const aad = (r) =>
  Buffer.from(
    JSON.stringify([
      r.id,
      r.userId,
      r.type,
      r.resetTokenId || r.verificationTokenId,
      new Date(r.expiresAt).toISOString(),
      r.keyId,
    ]),
  );
export function payloadCipher(config = {}) {
  const { outboxKeyId: current, outboxKeys: keys } = config;
  if (!current && !keys) return null;
  if (
    !current ||
    !/^[a-zA-Z0-9_-]{1,32}$/.test(current) ||
    !keys ||
    !Object.hasOwn(keys, current) ||
    Object.entries(keys).some(
      ([id, key]) =>
        !/^[a-zA-Z0-9_-]{1,32}$/.test(id) ||
        typeof key !== 'string' ||
        !/^[a-f0-9]{64}$/.test(key),
    )
  )
    throw new Error('Invalid outbox encryption configuration');
  return {
    seal(record, payload) {
      const keyId = current,
        nonce = randomBytes(12),
        cipher = createCipheriv(
          'aes-256-gcm',
          Buffer.from(keys[current], 'hex'),
          nonce,
        );
      cipher.setAAD(aad({ ...record, keyId }));
      const ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(payload), 'utf8'),
        cipher.final(),
      ]);
      return { keyId, nonce, ciphertext, tag: cipher.getAuthTag() };
    },
    open(record) {
      if (new Date(record.expiresAt) <= new Date())
        throw new Error('Expired payload');
      if (!Object.hasOwn(keys, record.keyId))
        throw new Error('Unavailable payload key');
      const cipher = createDecipheriv(
        'aes-256-gcm',
        Buffer.from(keys[record.keyId], 'hex'),
        record.nonce,
      );
      cipher.setAAD(aad(record));
      cipher.setAuthTag(record.tag);
      return JSON.parse(
        Buffer.concat([
          cipher.update(record.ciphertext),
          cipher.final(),
        ]).toString('utf8'),
      );
    },
  };
}
