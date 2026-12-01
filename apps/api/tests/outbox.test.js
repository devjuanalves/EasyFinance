import { it, expect } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { payloadCipher } from '../src/notifications/crypto.js';
import { memoryAdapter } from '../src/notifications/test-adapter.js';
import { parseEnv } from '../src/config/env.js';
const config = {
  outboxKeyId: 'current',
  outboxKeys: { current: randomBytes(32).toString('hex') },
};
const row = () => ({
  id: randomUUID(),
  userId: randomUUID(),
  type: 'reset',
  resetTokenId: randomUUID(),
  expiresAt: new Date(Date.now() + 60000),
});
it('outbox encryption round trips with unique nonces and no plaintext', () => {
  const cipher = payloadCipher(config),
    r = row(),
    payload = {
      email: 'fictional@example.test',
      token: randomBytes(32).toString('hex'),
    };
  const first = cipher.seal(r, payload),
    second = cipher.seal(r, payload);
  expect(first.nonce.equals(second.nonce)).toBe(false);
  expect(first.ciphertext.toString()).not.toContain(payload.token);
  expect(cipher.open({ ...r, ...first })).toEqual(payload);
});
it('authenticated encryption binds user, type, identifier, expiry and ciphertext', () => {
  const cipher = payloadCipher(config),
    r = row(),
    sealed = { ...r, ...cipher.seal(r, { token: 'fictional' }) };
  for (const patch of [
    { userId: randomUUID() },
    { id: randomUUID() },
    { type: 'verify' },
    { expiresAt: new Date(Date.now() + 120000) },
    { tag: Buffer.alloc(16) },
    { ciphertext: Buffer.alloc(20) },
  ])
    expect(() => cipher.open({ ...sealed, ...patch })).toThrow();
});
it('rotated keyrings decrypt pending older payloads only while old key is retained', () => {
  const r = row(),
    sealed = { ...r, ...payloadCipher(config).seal(r, { token: 'fictional' }) };
  const next = {
    outboxKeyId: 'next',
    outboxKeys: { ...config.outboxKeys, next: randomBytes(32).toString('hex') },
  };
  expect(payloadCipher(next).open(sealed)).toEqual({ token: 'fictional' });
  delete next.outboxKeys.current;
  expect(() => payloadCipher(next).open(sealed)).toThrow(
    'Unavailable payload key',
  );
});
it('missing keys disable encryption and malformed configuration fails without leaking input', () => {
  expect(payloadCipher({})).toBe(null);
  for (const keys of [null, {}, [], { current: 'private-secret' }])
    expect(() =>
      payloadCipher({ outboxKeyId: 'current', outboxKeys: keys }),
    ).toThrow('Invalid outbox encryption configuration');
  expect(() => parseEnv({ OUTBOX_KEYS_JSON: 'private-invalid-json' })).toThrow(
    'Invalid outbox encryption configuration',
  );
});
it('memory delivery is test-only and deduplicates stable message keys', async () => {
  expect(() => memoryAdapter({ nodeEnv: 'production' })).toThrow('test-only');
  const adapter = memoryAdapter({ nodeEnv: 'test' }),
    message = { idempotencyKey: randomUUID(), text: 'Fictional' };
  expect(await adapter.send(message)).toEqual({ accepted: true });
  await adapter.send(message);
  expect(adapter.messages).toHaveLength(1);
});
it('memory delivery respects cancellation and requires idempotency keys', async () => {
  const adapter = memoryAdapter({ nodeEnv: 'test' }),
    controller = new AbortController();
  controller.abort();
  await expect(
    adapter.send({ idempotencyKey: randomUUID(), signal: controller.signal }),
  ).rejects.toMatchObject({ category: 'timeout' });
  await expect(adapter.send({})).rejects.toThrow('Idempotency key');
  expect(adapter.messages).toHaveLength(0);
});
