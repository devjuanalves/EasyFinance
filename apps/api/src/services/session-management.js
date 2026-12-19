import {
  withIdentityActor,
  SESSION_IDLE_MS,
  missing,
} from '../repositories/access.js';
import { verifyPassword } from '../security/passwords.js';
import { consumeProof } from './mfa.js';
import { consumeIdentityLimit } from '../security/identity-rate.js';
import { tokenHash } from '../security/http.js';
import { securityEvent } from '../repositories/security-events.js';
import { ApiError } from '../validation/contracts.js';
export function sessionManagement(db, keys = process.env) {
  return {
    list: (auth) =>
      withIdentityActor(db, auth, async (tx) => {
        const now = new Date();
        const rows = await tx.authSession.findMany({
          where: {
            userId: auth.userId,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            tokenHash: true,
            createdAt: true,
            lastSeenAt: true,
            expiresAt: true,
          },
        });
        return rows
          .filter(
            (s) =>
              (s.lastSeenAt ?? s.createdAt).getTime() + SESSION_IDLE_MS >
              now.getTime(),
          )
          .map(({ tokenHash: hash, ...s }) => ({
            ...s,
            current: hash === auth.hash,
          }));
      }),
    async revoke(auth, input) {
      if (!['selected', 'others', 'all'].includes(input.scope))
        throw new ApiError(400, 'VALIDATION', 'Invalid revocation scope.');
      if (
        !(await consumeIdentityLimit(
          db,
          tokenHash('session-management:' + auth.userId),
          20,
        ))
      )
        throw new ApiError(429, 'RATE_LIMITED', 'Please try again later.');
      return withIdentityActor(db, auth, async (tx) => {
        const user = await tx.user.findUnique({ where: { id: auth.userId } });
        if (!(await verifyPassword(input.currentPassword, user.passwordHash)))
          throw new ApiError(
            401,
            'INVALID_CREDENTIALS',
            'Current password is incorrect.',
          );
        const factor = await tx.mfaFactor.findUnique({
          where: { userId: auth.userId },
        });
        if (
          factor?.active &&
          !(await consumeProof(tx, factor, input.code, keys))
        )
          throw new ApiError(
            400,
            'INVALID_MFA',
            'A current authenticator or recovery code is required.',
          );
        if (
          input.scope === 'selected' &&
          !(await tx.authSession.findFirst({
            where: { id: input.sessionId, userId: auth.userId },
          }))
        )
          throw missing();
        const where = {
          userId: auth.userId,
          revokedAt: null,
          ...(input.scope === 'selected'
            ? { id: input.sessionId }
            : input.scope === 'others'
              ? { tokenHash: { not: auth.hash } }
              : {}),
        };
        const current = await tx.authSession.findUnique({
          where: { tokenHash: auth.hash },
        });
        const result = await tx.authSession.updateMany({
          where,
          data: { revokedAt: new Date() },
        });
        // Pending password-verified logins must not restore access after revoke-all.
        if (input.scope !== 'selected')
          await tx.mfaChallenge.updateMany({
            where: { userId: auth.userId, usedAt: null },
            data: { usedAt: new Date() },
          });
        await securityEvent(tx, 'session_revoked', auth.userId);
        return {
          revoked: result.count,
          signInAgain:
            input.scope === 'all' ||
            (input.scope === 'selected' && input.sessionId === current.id),
        };
      });
    },
  };
}
