import { betaPolicy } from '../security/beta-policy.js';
import { mfaPolicy } from '../security/mfa-policy.js';
import { mfaCipher } from '../security/mfa.js';
import { hostingConfig } from './hosting.js';
import { emailConfig } from '../notifications/config.js';
import { payloadCipher } from '../notifications/crypto.js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({
  path: fileURLToPath(new URL('../../../../.env', import.meta.url)),
  quiet: true,
});
export function parseEnv(source = process.env) {
  betaPolicy(source);
  const policy = mfaPolicy(source);
  if (policy.mode !== 'off' || source.MFA_KEY_ID || source.MFA_KEYS_JSON)
    mfaCipher(source);
  const port = Number(source.API_PORT ?? source.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('API_PORT must be an integer from 1 to 65535');
  const nodeEnv = source.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv))
    throw new Error('Invalid NODE_ENV');
  const webOrigin = source.WEB_ORIGIN ?? 'http://localhost:5173';
  const url = new URL(webOrigin);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== webOrigin)
    throw new Error('WEB_ORIGIN must be an HTTP(S) origin');
  const apiMode = source.API_MODE ?? 'demo';
  if (!['api', 'demo'].includes(apiMode)) throw new Error('Invalid API_MODE');
  if (
    nodeEnv === 'production' &&
    (apiMode !== 'api' || url.protocol !== 'https:')
  )
    throw new Error('Production requires API mode and HTTPS origin');
  const identityRateSecret = source.IDENTITY_RATE_SECRET;
  if (apiMode === 'api' && !/^[a-f0-9]{64}$/.test(identityRateSecret || ''))
    throw new Error(
      'API mode requires IDENTITY_RATE_SECRET (32 random bytes encoded as hexadecimal)',
    );
  let outboxKeys;
  try {
    outboxKeys = source.OUTBOX_KEYS_JSON
      ? JSON.parse(source.OUTBOX_KEYS_JSON)
      : undefined;
  } catch {
    throw new Error('Invalid outbox encryption configuration');
  }
  const outboxKeyId = source.OUTBOX_KEY_ID;
  payloadCipher({ outboxKeyId, outboxKeys });
  const email = emailConfig(source);
  if (email.enabled && (url.protocol !== 'https:' || !outboxKeys))
    throw new Error('Email requires HTTPS and payload encryption');
  return {
    ...hostingConfig(source, nodeEnv, webOrigin),
    email,
    port,
    nodeEnv,
    webOrigin,
    apiMode,
    identityRateSecret,
    outboxKeyId,
    outboxKeys,
  };
}
export const env = parseEnv();
