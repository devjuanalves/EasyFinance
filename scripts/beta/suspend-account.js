// Operator-only, approved hosted target. No public administrative endpoint.
import 'dotenv/config';
import {
  createRuntimeClient,
  diagnoseRuntime,
} from '../../apps/api/src/db/runtime.js';
import { betaPolicy } from '../../apps/api/src/security/beta-policy.js';
import { securityEvent } from '../../apps/api/src/repositories/security-events.js';
const id = process.argv[2];
if (
  process.env.NODE_ENV !== 'production' ||
  process.env.APP_ENV !== 'staging' ||
  process.env.BETA_ACCOUNT_SUSPEND_ACK !== 'yes' ||
  !betaPolicy().invitations.some((i) => i.userId === id)
)
  throw new Error(
    'Explicit beta target, approved cohort identity and suspension acknowledgement required.',
  );
const db = createRuntimeClient();
try {
  await diagnoseRuntime(db);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid FOR UPDATE`;
    await tx.user.update({ where: { id }, data: { status: 'disabled' } });
    for (const model of [tx.authSession])
      await model.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    for (const model of [
      tx.mfaChallenge,
      tx.passwordResetToken,
      tx.emailVerificationToken,
    ])
      await model.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: new Date() },
      });
    await securityEvent(tx, 'session_revoked', id);
  });
  console.log(
    'Beta account disabled; sessions and pending identity challenges revoked. Financial records retained.',
  );
} catch {
  console.error(
    'Suspension failed. Review the approved target and role; no credential details are logged.',
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
