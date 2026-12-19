import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { ApiError } from '../validation/contracts.js';
const invalid = (message) => new ApiError(400, 'VALIDATION', message);
const unavailable = () =>
  new ApiError(
    503,
    'PASSWORD_SCREENING_UNAVAILABLE',
    'Password screening is unavailable. Try again later.',
  );
let cached;
// An operator-supplied, licensed offline corpus: one SHA-256 digest per line.
// SHA-256 is a lookup identifier here, never the credential storage algorithm.
export function offlinePasswordSet(source = process.env) {
  const path = source.PASSWORD_BLOCKLIST_FILE;
  if (!path) {
    if (source.NODE_ENV === 'production') throw unavailable();
    return null;
  }
  const expected = source.PASSWORD_BLOCKLIST_SHA256;
  try {
    const reviewed = source.PASSWORD_BLOCKLIST_REVIEWED_AT;
    if (source.NODE_ENV === 'production' || reviewed) {
      const date = Date.parse(reviewed);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(reviewed || '') ||
        !Number.isFinite(date) ||
        new Date(date).toISOString().slice(0, 10) !== reviewed ||
        date > Date.now() ||
        Date.now() - date > 90 * 86400000
      )
        throw unavailable();
    }
    if (!isAbsolute(path) || !/^[a-f0-9]{64}$/.test(expected || ''))
      throw unavailable();
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw unavailable();
    const identity = `${path}:${expected}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    if (cached?.identity === identity) return cached.values;
    const bytes = readFileSync(path);
    if (createHash('sha256').update(bytes).digest('hex') !== expected)
      throw unavailable();
    const lines = bytes.toString('utf8').trim().split(/\r?\n/);
    if (lines.some((line) => !/^[a-f0-9]{64}$/.test(line))) throw unavailable();
    const values = new Set(lines);
    if (values.size < 3000) throw unavailable();
    cached = { identity, values };
    return values;
  } catch {
    throw unavailable();
  }
}
export function newPassword(value, email = '', source = process.env) {
  if (
    typeof value !== 'string' ||
    [...value].length < 15 ||
    [...value].length > 128 ||
    !value.isWellFormed()
  )
    throw invalid('Use a password of 15–128 characters.');
  // Whole-password contextual matches, not arbitrary substring/composition rules.
  const canonical = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const context = [
    'easyfinance',
    'easyfinancev1',
    email
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ''),
  ].filter(Boolean);
  if (
    context.some(
      (word) =>
        canonical === word ||
        (canonical.startsWith(word) &&
          /^\d+$/.test(canonical.slice(word.length))),
    )
  )
    throw invalid(
      'Choose a password unrelated to your account or EasyFinance.',
    );
  const blocked = offlinePasswordSet(source);
  if (blocked?.has(createHash('sha256').update(value, 'utf8').digest('hex')))
    throw invalid(
      'This password appears in the configured unsafe-password list. Choose another.',
    );
  return value;
}
