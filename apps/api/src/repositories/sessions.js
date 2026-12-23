import { betaAccountAllowed } from '../security/beta-policy.js';
import { ApiError } from '../validation/contracts.js';
import { randomBytes } from 'node:crypto';
import { tokenHash } from '../security/http.js';
import { securityEvent } from './security-events.js';
import { sessionUser } from './access.js';
// Caller holds the user row lock and has completed all required authentication.
export async function issueSession(
  tx,
  user,
  remember = false,
  previousHash = null,
  factorVersion = null,
) {
  if (!betaAccountAllowed(user.id))
    throw new ApiError(
      401,
      'UNAUTHENTICATED',
      'Account access is unavailable.',
    );
  if (previousHash) {
    const revoked = await tx.authSession.updateMany({
      where: { userId: user.id, tokenHash: previousHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count) await securityEvent(tx, 'session_revoked', user.id);
  }
  const existing = await tx.authSession.findMany({
    where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if (existing.length >= 5) {
    await tx.authSession.updateMany({
      where: { id: { in: existing.slice(4).map((s) => s.id) } },
      data: { revokedAt: new Date() },
    });
    await securityEvent(tx, 'session_revoked', user.id);
  }
  const token = randomBytes(32).toString('hex');
  const session = await tx.authSession.create({
    data: {
      userId: user.id,
      tokenHash: tokenHash(token),
      lastSeenAt: new Date(),
      expiresAt: new Date(
        Date.now() + (remember ? 7 * 86400000 : 12 * 3600000),
      ),
    },
  });
  if (factorVersion !== null)
    await tx.mfaSessionProof.create({
      data: { id: session.id, userId: user.id, factorVersion },
    });
  await securityEvent(tx, 'login_succeeded', user.id);
  return { token, user: await sessionUser(tx, user), rememberMe: remember };
}
