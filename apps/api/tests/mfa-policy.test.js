import { test, expect } from 'vitest';
import { mfaPolicy, requiresMfa } from '../src/security/mfa-policy.js';
import { parseEnv } from '../src/config/env.js';
const id = '00000000-0000-4000-8000-000000000001';
test('MFA policy defaults off and supports explicit cohort/all without email identity', () => {
  expect(requiresMfa(id, {})).toBe(false);
  expect(
    requiresMfa(id, { MFA_ENFORCEMENT: 'cohort', MFA_REQUIRED_USER_IDS: id }),
  ).toBe(true);
  expect(requiresMfa(id, { MFA_ENFORCEMENT: 'all' })).toBe(true);
  for (const source of [
    { MFA_ENFORCEMENT: 'unknown' },
    { MFA_ENFORCEMENT: 'cohort' },
    {
      MFA_ENFORCEMENT: 'cohort',
      MFA_REQUIRED_USER_IDS: 'founder@example.test',
    },
    { MFA_REQUIRED_USER_IDS: id },
  ])
    expect(() => mfaPolicy(source)).toThrow();
});
test('mandatory policy and partial MFA encryption configuration fail startup closed', () => {
  expect(() => parseEnv({ MFA_ENFORCEMENT: 'all' })).toThrow();
  expect(() => parseEnv({ MFA_KEY_ID: 'missing' })).toThrow();
  expect(() => parseEnv({ MFA_KEYS_JSON: '{}' })).toThrow();
  expect(parseEnv({ MFA_ENFORCEMENT: 'off' }).apiMode).toBe('demo');
});
