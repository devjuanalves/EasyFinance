import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
import { ApiError } from '../validation/contracts.js';
export const mfaUnavailable = () =>
  new ApiError(
    503,
    'MFA_UNAVAILABLE',
    'Authenticator service is unavailable. Try again later.',
  );
export function mfaCipher(source = process.env) {
  try {
    const current = source.MFA_KEY_ID;
    const keys = JSON.parse(source.MFA_KEYS_JSON || '{}');
    if (
      !/^[\w-]{1,32}$/.test(current || '') ||
      !Object.hasOwn(keys, current) ||
      Object.entries(keys).some(
        ([id, key]) => !/^[\w-]{1,32}$/.test(id) || !/^[a-f0-9]{64}$/.test(key),
      )
    )
      throw mfaUnavailable();
    const aad = (id, purpose, keyId) =>
      Buffer.from(JSON.stringify(['easyfinance-mfa-v1', id, purpose, keyId]));
    return {
      seal(id, purpose, secret) {
        const nonce = randomBytes(12),
          c = createCipheriv(
            'aes-256-gcm',
            Buffer.from(keys[current], 'hex'),
            nonce,
          );
        c.setAAD(aad(id, purpose, current));
        const ciphertext = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
        return {
          keyId: current,
          nonce: nonce.toString('hex'),
          ciphertext: ciphertext.toString('hex'),
          tag: c.getAuthTag().toString('hex'),
        };
      },
      open(id, purpose, record) {
        try {
          if (!Object.hasOwn(keys, record.keyId)) throw mfaUnavailable();
          const c = createDecipheriv(
            'aes-256-gcm',
            Buffer.from(keys[record.keyId], 'hex'),
            Buffer.from(record.nonce, 'hex'),
          );
          c.setAAD(aad(id, purpose, record.keyId));
          c.setAuthTag(Buffer.from(record.tag, 'hex'));
          return Buffer.concat([
            c.update(Buffer.from(record.ciphertext, 'hex')),
            c.final(),
          ]).toString('utf8');
        } catch {
          throw mfaUnavailable();
        }
      },
    };
  } catch {
    throw mfaUnavailable();
  }
}
export const secret = () => new Secret({ size: 20 }).base32;
export const totp = (value, label = 'EasyFinance') =>
  new TOTP({
    issuer: 'EasyFinance',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(value),
  });
// Compare all three server-clock steps; no browser time or dynamic drift widening.
export function acceptedStep(value, code, last = -1n, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const generator = totp(value),
    step = Math.floor(now / 30000);
  let accepted = null;
  for (const offset of [-1, 0, 1]) {
    const candidate = step + offset;
    const matches = timingSafeEqual(
      Buffer.from(code),
      Buffer.from(generator.generate({ timestamp: candidate * 30000 })),
    );
    if (matches && BigInt(candidate) > last) accepted = BigInt(candidate);
  }
  return accepted;
}
