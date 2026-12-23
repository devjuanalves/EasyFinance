import {
  invitationAccount,
  betaAccountAllowed,
} from '../security/beta-policy.js';
import { issueSession } from '../repositories/sessions.js';
import { newPassword } from '../security/password-policy.js';
import { securityEvent } from '../repositories/security-events.js';
import { randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from '../security/passwords.js';
import { tokenHash } from '../security/http.js';
import { ApiError } from '../validation/contracts.js';
import {
  withIdentityActor as withActor,
  sessionUser,
  unauthorized,
} from '../repositories/access.js';
export function authentication(db) {
  return {
    async register(input) {
      const invitedId = invitationAccount(input.email, input.invitationCode);
      const passwordHash = await hashPassword(
        newPassword(input.password, input.email),
      );
      try {
        await db.user.create({
          data: {
            ...(invitedId ? { id: invitedId } : {}),
            email: input.email,
            fullName: input.fullName,
            passwordHash,
          },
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
      if (!ok || user.status !== 'active' || !betaAccountAllowed(user.id)) {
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
          current.status !== 'active' ||
          !betaAccountAllowed(current.id)
        )
          throw unauthorized();
        const factor = await tx.mfaFactor.findUnique({
          where: { userId: user.id },
        });
        if (factor?.active) {
          const challenge = randomBytes(32).toString('hex');
          await tx.mfaChallenge.create({
            data: {
              userId: user.id,
              tokenHash: tokenHash('mfa:' + challenge),
              credentialVersion: tokenHash(
                current.passwordHash + ':' + current.email,
              ),
              factorVersion: factor.version,
              previousHash,
              rememberMe: Boolean(input.rememberMe),
              expiresAt: new Date(Date.now() + 300000),
            },
          });
          return { mfaRequired: true, challenge };
        }
        return issueSession(tx, current, input.rememberMe, previousHash);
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
