import { newPassword } from '../security/password-policy.js';
import { securityEvent } from '../repositories/security-events.js';
import { randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from '../security/passwords.js';
import { tokenHash } from '../security/http.js';
import { ApiError } from '../validation/contracts.js';
import {
  withActor,
  sessionUser,
  unauthorized,
} from '../repositories/access.js';
export function authentication(db) {
  return {
    async register(input) {
      const passwordHash = await hashPassword(
        newPassword(input.password, input.email),
      );
      try {
        await db.user.create({
          data: { email: input.email, fullName: input.fullName, passwordHash },
        });
      } catch (e) {
        if (e.code !== 'P2002') throw e;
      }
      return {
        message:
          'Registration request processed. Sign in to continue; recovery email is not available.',
      };
    },
    async login(input, previousHash = null) {
      const user = await db.user.findUnique({ where: { email: input.email } });
      const ok = await verifyPassword(input.password, user?.passwordHash);
      if (!ok || user.status !== 'active') {
        await securityEvent(db, 'login_failed', user?.id);
        throw new ApiError(
          401,
          'INVALID_CREDENTIALS',
          'Email or password is incorrect.',
        );
      }
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id=${user.id}::uuid FOR UPDATE`;
        const current = await tx.user.findUnique({ where: { id: user.id } });
        if (
          current.passwordHash !== user.passwordHash ||
          current.status !== 'active'
        )
          throw unauthorized();
        if (previousHash) {
          const revoked = await tx.authSession.updateMany({
            where: {
              userId: user.id,
              tokenHash: previousHash,
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
          if (revoked.count)
            await securityEvent(tx, 'session_revoked', user.id);
        }
        // Serialize concurrent logins with the user lock; keep at most five sessions.
        const existing = await tx.authSession.findMany({
          where: {
            userId: user.id,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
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
        await tx.authSession.create({
          data: {
            userId: user.id,
            tokenHash: tokenHash(token),
            lastSeenAt: new Date(),
            expiresAt: new Date(
              Date.now() + (input.rememberMe ? 7 * 86400000 : 12 * 3600000),
            ),
          },
        });
        await securityEvent(tx, 'login_succeeded', user.id);
        return { token, user: await sessionUser(tx, current) };
      });
    },
    session: (auth) =>
      withActor(db, auth, async (tx) =>
        sessionUser(
          tx,
          await tx.user.findUnique({ where: { id: auth.userId } }),
        ),
      ),
    logout: (auth) =>
      withActor(db, auth, async (tx) => {
        await tx.authSession.update({
          where: { tokenHash: auth.hash },
          data: { revokedAt: new Date() },
        });
        await securityEvent(tx, 'session_revoked', auth.userId);
        return { revoked: true };
      }),
    password: (auth, input) =>
      withActor(db, auth, async (tx) => {
        const u = await tx.user.findUnique({ where: { id: auth.userId } });
        if (!(await verifyPassword(input.currentPassword, u.passwordHash)))
          throw new ApiError(
            401,
            'INVALID_CREDENTIALS',
            'Current password is incorrect.',
          );
        await tx.user.update({
          where: { id: u.id },
          data: {
            passwordHash: await hashPassword(
              newPassword(input.password, u.email),
            ),
          },
        });
        await tx.authSession.updateMany({
          where: { userId: u.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.passwordResetToken.updateMany({
          where: { userId: u.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await tx.emailVerificationToken.updateMany({
          where: { userId: u.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await securityEvent(tx, 'password_changed', u.id);
        await securityEvent(tx, 'session_revoked', u.id);
        return { changed: true };
      }),
  };
}
