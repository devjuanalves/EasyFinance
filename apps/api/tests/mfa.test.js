import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { mfaCipher, acceptedStep, secret, totp } from '../src/security/mfa.js';
const keys = {
  MFA_KEY_ID: 'v1',
  MFA_KEYS_JSON: JSON.stringify({ v1: randomBytes(32).toString('hex') }),
};
describe('MFA primitives', () => {
  it('matches RFC6238 SHA1 vectors through the maintained implementation', () => {
    const t = new TOTP({
      secret: Secret.fromUTF8('12345678901234567890'),
      digits: 8,
      algorithm: 'SHA1',
      period: 30,
    });
    for (const [time, code] of [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
      [20000000000, '65353130'],
    ])
      expect(t.generate({ timestamp: time * 1000 })).toBe(code);
  });
  it('accepts only a bounded three-step window and rejects reused steps', () => {
    const s = secret(),
      now = 1800000000000,
      t = totp(s);
    for (const delta of [-1, 0, 1]) {
      const code = t.generate({ timestamp: now + delta * 30000 }),
        step = BigInt(now / 30000 + delta);
      expect(acceptedStep(s, code, -1n, now)).toBe(step);
      expect(acceptedStep(s, code, step, now)).toBeNull();
    }
    expect(
      acceptedStep(s, t.generate({ timestamp: now - 90000 }), -1n, now),
    ).toBeNull();
    expect(acceptedStep(s, '12345x', -1n, now)).toBeNull();
  });
  it('generates unique 160-bit secrets and standard provisioning URIs', () => {
    const a = secret();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(a).not.toBe(secret());
    expect(totp(a, 'synthetic@example.test').toString()).toContain(
      'otpauth://totp/',
    );
  });
  it('authenticates ciphertext ownership, purpose, integrity and key versions', () => {
    const c = mfaCipher(keys),
      s = secret(),
      sealed = c.seal('user-factor', 'active', s);
    expect(c.open('user-factor', 'active', sealed)).toBe(s);
    expect(() => c.open('another', 'active', sealed)).toThrow();
    expect(() => c.open('user-factor', 'pending', sealed)).toThrow();
    expect(() =>
      c.open('user-factor', 'active', { ...sealed, tag: '00'.repeat(16) }),
    ).toThrow();
    expect(() =>
      c.open('user-factor', 'active', { ...sealed, keyId: 'missing' }),
    ).toThrow();
    expect(JSON.stringify(sealed)).not.toContain(s);
  });
  it('fails closed on absent or malformed keys', () => {
    for (const config of [
      {},
      { MFA_KEY_ID: 'v1', MFA_KEYS_JSON: 'broken' },
      { MFA_KEY_ID: 'v1', MFA_KEYS_JSON: '{"v1":"weak"}' },
    ])
      expect(() => mfaCipher(config)).toThrow();
  });
});

it('key rotation reads retained old versions and fails safely after key loss', () => {
  const old = mfaCipher(keys),
    value = secret(),
    record = old.seal('factor', 'active', value);
  const ring = {
    ...JSON.parse(keys.MFA_KEYS_JSON),
    v2: randomBytes(32).toString('hex'),
  };
  const current = mfaCipher({
    MFA_KEY_ID: 'v2',
    MFA_KEYS_JSON: JSON.stringify(ring),
  });
  expect(current.open('factor', 'active', record)).toBe(value);
  expect(current.seal('factor', 'active', value).keyId).toBe('v2');
  delete ring.v1;
  expect(() =>
    mfaCipher({ MFA_KEY_ID: 'v2', MFA_KEYS_JSON: JSON.stringify(ring) }).open(
      'factor',
      'active',
      record,
    ),
  ).toThrow();
});
