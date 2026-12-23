import { it, expect } from 'vitest';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import {
  betaPolicy,
  invitationAccount,
  betaAccountAllowed,
  publicBetaPolicy,
} from '../src/security/beta-policy.js';
const code = randomBytes(32).toString('hex');
const entry = {
  userId: randomUUID(),
  email: 'fictional@example.test',
  tokenHash: createHash('sha256')
    .update('beta:' + code)
    .digest('hex'),
  expiresAt: new Date(Date.now() + 60000).toISOString(),
};
const source = (entries = [entry]) => ({
  BETA_MODE: 'closed',
  BETA_CONTACTS_VERIFIED: 'yes',
  BETA_SUPPORT_EMAIL: 'support@example.test',
  BETA_PRIVACY_EMAIL: 'privacy@example.test',
  MFA_ENFORCEMENT: 'all',
  BETA_INVITATIONS_JSON: JSON.stringify(entries),
});
it('requires closed mode on Railway and mandatory MFA in closed beta', () => {
  expect(() => betaPolicy({ RAILWAY_ENVIRONMENT_ID: 'beta' })).toThrow();
  expect(() => betaPolicy({ ...source(), MFA_ENFORCEMENT: 'off' })).toThrow();
  expect(betaPolicy(source([])).invitations).toEqual([]);
  expect(betaPolicy({}).enabled).toBe(false);
});
it('binds a valid expiring invitation to its assigned account and email', () => {
  expect(invitationAccount(entry.email, code, source())).toBe(entry.userId);
  for (const [email, token, config] of [
    [entry.email, undefined, source()],
    ['other@example.test', code, source()],
    [entry.email, '0'.repeat(64), source()],
    [
      entry.email,
      code,
      source([{ ...entry, expiresAt: '2020-01-01T00:00:00Z' }]),
    ],
  ])
    expect(() => invitationAccount(email, token, config)).toThrow(
      'valid invitation',
    );
});
it('bounds the cohort and rejects malformed or duplicate entries', () => {
  for (const entries of [
    [entry, entry],
    Array(11).fill(entry),
    [{ ...entry, tokenHash: code + 'x' }],
    [{ ...entry, userId: 'bad' }],
    [{ ...entry, email: 'Upper@Example.test' }],
    [{ ...entry, expiresAt: 'bad' }],
    [{ ...entry, role: 'owner' }],
  ])
    expect(() => betaPolicy(source(entries))).toThrow();
});
it('withdraws access when an account leaves the cohort, independent of email changes or invitation expiry', () => {
  expect(betaAccountAllowed(entry.userId, source())).toBe(true);
  expect(betaAccountAllowed(randomUUID(), source())).toBe(false);
  expect(betaAccountAllowed(entry.userId, source([]))).toBe(false);
  expect(
    betaAccountAllowed(
      entry.userId,
      source([{ ...entry, expiresAt: '2020-01-01T00:00:00Z' }]),
    ),
  ).toBe(true);
});

it('keeps invitations disabled until dedicated contacts are verified', () => {
  expect(() =>
    betaPolicy({ ...source(), BETA_CONTACTS_VERIFIED: 'no' }),
  ).toThrow();
  expect(() => betaPolicy({ ...source(), BETA_SUPPORT_EMAIL: '' })).toThrow();
});
it('publishes only explicitly verified contacts, never invitation metadata', () => {
  const pending = { ...source([]), BETA_CONTACTS_VERIFIED: 'no' };
  expect(publicBetaPolicy(pending)).toEqual({
    enabled: true,
    name: 'EasyFinance Private Beta',
    supportEmail: null,
    privacyEmail: null,
  });
  expect(Object.keys(publicBetaPolicy(source()))).toEqual([
    'enabled',
    'name',
    'supportEmail',
    'privacyEmail',
  ]);
  expect(publicBetaPolicy(source()).supportEmail).toBe('support@example.test');
});
