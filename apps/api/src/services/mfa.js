import { randomBytes } from 'node:crypto';
import { requiresMfa } from '../security/mfa-policy.js';
import QRCode from 'qrcode';
import { Prisma } from '../../../../database/generated/client/index.js';
import { ApiError } from '../validation/contracts.js';
import { withIdentityActor as withActor } from '../repositories/access.js';
import { issueSession } from '../repositories/sessions.js';
import { securityEvent } from '../repositories/security-events.js';
import { consumeIdentityLimit } from '../security/identity-rate.js';
import { verifyPassword } from '../security/passwords.js';
import { tokenHash } from '../security/http.js';
import { mfaCipher, secret, totp, acceptedStep } from '../security/mfa.js';
const invalid = () =>
  new ApiError(
    400,
    'INVALID_MFA',
    'The code or challenge is invalid or expired.',
  );
async function limit(db, userId) {
  if (!(await consumeIdentityLimit(db, tokenHash('mfa-account:' + userId), 20)))
    throw new ApiError(429, 'RATE_LIMITED', 'Please try again later.');
}
async function password(tx, userId, value) {
  const user = await tx.user.findUnique({ where: { id: userId } });
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    !(await verifyPassword(value, user.passwordHash))
  )
    throw new ApiError(
      401,
      'INVALID_CREDENTIALS',
      'Current password is incorrect.',
    );
  return user;
}
async function revoke(tx, userId) {
  await tx.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await tx.mfaChallenge.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  await securityEvent(tx, 'session_revoked', userId);
}
async function recoveryCodes(tx, userId) {
  await tx.mfaRecoveryCode.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  const codes = Array.from({ length: 10 }, () =>
    randomBytes(16).toString('hex'),
  );
  await tx.mfaRecoveryCode.createMany({
    data: codes.map((code) => ({
      userId,
      codeHash: tokenHash('mfa-recovery:' + userId + ':' + code),
    })),
  });
  return codes;
}
export async function consumeProof(tx, factor, code, keys) {
  if (typeof code !== 'string') return false;
  if (/^[a-f0-9]{32}$/.test(code)) {
    const used = await tx.mfaRecoveryCode.updateMany({
      where: {
        userId: factor.userId,
        codeHash: tokenHash('mfa-recovery:' + factor.userId + ':' + code),
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
    if (used.count) await securityEvent(tx, 'mfa_recovery_used', factor.userId);
    return Boolean(used.count);
  }
  const step = acceptedStep(
    mfaCipher(keys).open(factor.id, 'active', factor.active),
    code,
    factor.lastStep,
  );
  if (step === null) return false;
  await tx.mfaFactor.update({
    where: { id: factor.id },
    data: { lastStep: step },
  });
  return true;
}
export function mfaService(db, keys = process.env) {
  const get = (tx, userId) => tx.mfaFactor.findUnique({ where: { userId } });
  const management = async (auth, fn) => {
    await limit(db, auth.userId);
    return withActor(db, auth, fn);
  };
  return {
    status: (auth) =>
      withActor(db, auth, async (tx) => {
        const f = await get(tx, auth.userId);
        let enrollmentAvailable = true;
        try {
          mfaCipher(keys);
        } catch {
          enrollmentAvailable = false;
        }
        return {
          enabled: Boolean(f?.active),
          enrollmentAvailable,
          pending: Boolean(f?.pending && f.pendingUntil > new Date()),
          recoveryRemaining: await tx.mfaRecoveryCode.count({
            where: { userId: auth.userId, usedAt: null },
          }),
        };
      }),
    begin: (auth, input) =>
      management(auth, async (tx) => {
        const user = await password(tx, auth.userId, input.currentPassword);
        const cipher = mfaCipher(keys);
        let f = await get(tx, user.id);
        if (f?.pending && f.pendingUntil > new Date())
          throw new ApiError(
            409,
            'ENROLLMENT_PENDING',
            'Enrollment is already pending. Cancel it or wait for expiry.',
          );
        if (f?.active && !(await consumeProof(tx, f, input.code, keys)))
          throw invalid();
        if (!f) f = await tx.mfaFactor.create({ data: { userId: user.id } });
        const value = secret(),
          uri = totp(value, user.email).toString();
        await tx.mfaFactor.update({
          where: { id: f.id },
          data: {
            pending: cipher.seal(f.id, 'pending', value),
            pendingUntil: new Date(Date.now() + 600000),
            pendingSession: auth.hash,
          },
        });
        await securityEvent(tx, 'mfa_enrollment_started', user.id);
        return {
          manualKey: value,
          uri,
          qr: await QRCode.toDataURL(uri, { width: 240, margin: 2 }),
          expiresInSeconds: 600,
        };
      }),
    cancel: (auth) =>
      management(auth, async (tx) => {
        const f = await get(tx, auth.userId);
        if (f?.pendingSession === auth.hash)
          await tx.mfaFactor.update({
            where: { id: f.id },
            data: {
              pending: Prisma.DbNull,
              pendingUntil: null,
              pendingSession: null,
            },
          });
        return { cancelled: true };
      }),
    activate: (auth, input) =>
      management(auth, async (tx) => {
        await password(tx, auth.userId, input.currentPassword);
        const f = await get(tx, auth.userId);
        if (
          !f?.pending ||
          f.pendingUntil <= new Date() ||
          f.pendingSession !== auth.hash
        )
          throw invalid();
        const cipher = mfaCipher(keys),
          value = cipher.open(f.id, 'pending', f.pending);
        const step = acceptedStep(value, input.code);
        if (step === null) throw invalid();
        await tx.mfaFactor.update({
          where: { id: f.id },
          data: {
            active: cipher.seal(f.id, 'active', value),
            version: { increment: 1 },
            lastStep: step,
            pending: Prisma.DbNull,
            pendingUntil: null,
            pendingSession: null,
          },
        });
        const codes = await recoveryCodes(tx, auth.userId);
        await revoke(tx, auth.userId);
        await securityEvent(
          tx,
          f.active ? 'mfa_rotated' : 'mfa_activated',
          auth.userId,
        );
        return { recoveryCodes: codes, signInAgain: true };
      }),
    rotateRecovery: (auth, input) =>
      management(auth, async (tx) => {
        await password(tx, auth.userId, input.currentPassword);
        const f = await get(tx, auth.userId);
        if (!f?.active || !(await consumeProof(tx, f, input.code, keys)))
          throw invalid();
        const codes = await recoveryCodes(tx, auth.userId);
        await revoke(tx, auth.userId);
        await securityEvent(tx, 'mfa_recovery_rotated', auth.userId);
        return { recoveryCodes: codes, signInAgain: true };
      }),
    disable: (auth, input) =>
      management(auth, async (tx) => {
        if (requiresMfa(auth.userId))
          throw new ApiError(
            403,
            'MFA_REQUIRED',
            'Your account requires MFA. Replace the authenticator instead of removing it.',
          );
        await password(tx, auth.userId, input.currentPassword);
        const f = await get(tx, auth.userId);
        if (!f?.active || !(await consumeProof(tx, f, input.code, keys)))
          throw invalid();
        await tx.mfaFactor.update({
          where: { id: f.id },
          data: {
            active: Prisma.DbNull,
            pending: Prisma.DbNull,
            pendingUntil: null,
            pendingSession: null,
            version: { increment: 1 },
            lastStep: -1n,
          },
        });
        await tx.mfaRecoveryCode.updateMany({
          where: { userId: auth.userId, usedAt: null },
          data: { usedAt: new Date() },
        });
        await revoke(tx, auth.userId);
        await securityEvent(tx, 'mfa_disabled', auth.userId);
        return { disabled: true, signInAgain: true };
      }),
    async complete(raw, code) {
      if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw))
        throw invalid();
      const hash = tokenHash('mfa:' + raw),
        found = await db.mfaChallenge.findUnique({
          where: { tokenHash: hash },
        });
      if (!found) throw invalid();
      await limit(db, found.userId);
      const result = await db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id=${found.userId}::uuid FOR UPDATE`;
          const user = await tx.user.findUnique({
              where: { id: found.userId },
            }),
            c = await tx.mfaChallenge.findUnique({
              where: { tokenHash: hash },
            }),
            f = await get(tx, found.userId);
          if (
            !c ||
            c.usedAt ||
            c.expiresAt <= new Date() ||
            c.attempts >= 5 ||
            user.status !== 'active' ||
            c.credentialVersion !==
              tokenHash(user.passwordHash + ':' + user.email) ||
            !f?.active ||
            f.version !== c.factorVersion
          )
            return null;
          await tx.mfaChallenge.update({
            where: { id: c.id },
            data: { attempts: { increment: 1 } },
          });
          if (!(await consumeProof(tx, f, code, keys))) {
            await securityEvent(tx, 'mfa_failed', user.id);
            return null; // Commit failed-attempt accounting; do not throw inside this transaction.
          }
          await tx.mfaChallenge.update({
            where: { id: c.id },
            data: { usedAt: new Date() },
          });
          await securityEvent(tx, 'mfa_verified', user.id);
          return issueSession(
            tx,
            user,
            c.rememberMe,
            c.previousHash,
            f.version,
          );
        },
        { timeout: 10000 },
      );
      if (!result) throw invalid();
      return result;
    },
  };
}
