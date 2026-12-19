import { test, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  newPassword,
  offlinePasswordSet,
} from '../src/security/password-policy.js';
const hash = (v) => createHash('sha256').update(v).digest('hex');
test('new credentials use code-point length without composition or trimming rules', () => {
  expect(newPassword('a'.repeat(15), '', {})).toBe('a'.repeat(15));
  expect(newPassword('🔐'.repeat(128), '', {})).toBe('🔐'.repeat(128));
  expect(newPassword(' spaces are valid ', '', {})).toBe(' spaces are valid ');
  expect(() => newPassword('🔐'.repeat(14), '', {})).toThrow('15–128');
  expect(() => newPassword('a'.repeat(129), '', {})).toThrow('15–128');
  expect(() => newPassword('a'.repeat(15) + '\ud800', '', {})).toThrow(
    '15–128',
  );
});
test('whole contextual passwords and simple numbered variants are rejected', () => {
  expect(() => newPassword('EasyFinance123456!', '', {})).toThrow('unrelated');
  expect(() =>
    newPassword('LongAccountName123', 'longaccountname@example.test', {}),
  ).toThrow('unrelated');
  expect(newPassword('I enjoy EasyFinance tools', '', {})).toBe(
    'I enjoy EasyFinance tools',
  );
});
test('production password creation fails closed without an offline corpus', () => {
  expect(() =>
    newPassword('a fictional long passphrase', '', { NODE_ENV: 'production' }),
  ).toThrow('unavailable');
});
test('offline hash corpus rejects matches, verifies integrity and rejects malformed/small files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ef-password-policy-'));
  const file = join(dir, 'hashes.txt');
  const candidate = 'synthetic blocked passphrase';
  const content = [
    hash(candidate),
    ...Array.from({ length: 2999 }, (_, i) => hash(`fictional-${i}`)),
  ].join('\n');
  const source = {
    NODE_ENV: 'production',
    PASSWORD_BLOCKLIST_REVIEWED_AT: new Date().toISOString().slice(0, 10),
    PASSWORD_BLOCKLIST_FILE: file,
    PASSWORD_BLOCKLIST_SHA256: hash(content),
  };
  try {
    writeFileSync(file, content, { mode: 0o600 });
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_REVIEWED_AT: '2000-01-01',
      }),
    ).toThrow('unavailable');
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_REVIEWED_AT: '2999-01-01',
      }),
    ).toThrow('unavailable');
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_REVIEWED_AT: undefined,
      }),
    ).toThrow('unavailable');
    expect(offlinePasswordSet(source).size).toBe(3000);
    expect(() => newPassword(candidate, '', source)).toThrow('unsafe-password');
    expect(newPassword('a different synthetic passphrase', '', source)).toBe(
      'a different synthetic passphrase',
    );
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_SHA256: '0'.repeat(64),
      }),
    ).toThrow('unavailable');
    writeFileSync(file, 'malformed');
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_SHA256: hash('malformed'),
      }),
    ).toThrow('unavailable');
    writeFileSync(file, hash(candidate));
    expect(() =>
      offlinePasswordSet({
        ...source,
        PASSWORD_BLOCKLIST_SHA256: hash(hash(candidate)),
      }),
    ).toThrow('unavailable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
