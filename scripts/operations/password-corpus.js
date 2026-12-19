import 'dotenv/config';
import { offlinePasswordSet } from '../../apps/api/src/security/password-policy.js';
try {
  const values = offlinePasswordSet({ ...process.env, NODE_ENV: 'production' });
  console.log(
    JSON.stringify({
      event: 'password_corpus_validated',
      entries: values.size,
      reviewedAt: process.env.PASSWORD_BLOCKLIST_REVIEWED_AT,
      coverageApproved: false,
    }),
  );
} catch {
  console.error(
    'Password corpus validation failed. Check the private file, digest and review date. No credentials were inspected.',
  );
  process.exitCode = 1;
}
