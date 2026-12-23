// Offline operator utility. Never prints codes, addresses or credential material.
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { betaPolicy } from '../../apps/api/src/security/beta-policy.js';
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error(
    'Usage: node scripts/beta/invitations.js INPUT_JSON PRIVATE_OUTPUT_JSON',
  );
const emails = JSON.parse(readFileSync(input, 'utf8'));
if (
  !Array.isArray(emails) ||
  !emails.length ||
  emails.length > 10 ||
  emails.some((e) => typeof e !== 'string')
)
  throw new Error('Provide one to ten email addresses.');
const expiresAt = new Date(Date.now() + 48 * 3600000).toISOString();
const manualDelivery = emails.map((email) => ({
  userId: randomUUID(),
  email: email.trim().toLowerCase(),
  code: randomBytes(32).toString('hex'),
  expiresAt,
}));
const invitations = manualDelivery.map(({ code, ...entry }) => ({
  ...entry,
  tokenHash: createHash('sha256')
    .update('beta:' + code)
    .digest('hex'),
}));
betaPolicy({
  ...process.env,
  BETA_MODE: 'closed',
  MFA_ENFORCEMENT: 'all',
  BETA_INVITATIONS_JSON: JSON.stringify(invitations),
});
writeFileSync(
  output,
  JSON.stringify({ invitations, manualDelivery }, null, 2) + '\n',
  { mode: 0o600, flag: 'wx' },
);
console.log(
  'Private invitation bundle created. Configure hashes only; deliver each code individually through a verified private channel.',
);
