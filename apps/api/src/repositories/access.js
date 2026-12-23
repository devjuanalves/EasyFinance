import { betaAccountAllowed } from '../security/beta-policy.js';
import { ApiError } from '../validation/contracts.js';
import { enrollmentRequired, enrollmentError } from '../security/mfa-policy.js';
export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const unauthorized = () =>
  new ApiError(
    401,
    'UNAUTHENTICATED',
    'Your session is unavailable or expired. Sign in again.',
  );
export const missing = () =>
  new ApiError(404, 'NOT_FOUND', 'Record not found.');
export async function activeSession(db, hash) {
  const s = await db.authSession.findUnique({
    where: { tokenHash: hash },
    include: { user: true },
  });
  if (
    !s ||
    s.revokedAt ||
    s.expiresAt <= new Date() ||
    (s.lastSeenAt ?? s.createdAt).getTime() + SESSION_IDLE_MS <= Date.now() ||
    s.user.status !== 'active' ||
    !betaAccountAllowed(s.userId)
  )
    throw unauthorized();
  const factor = await db.mfaFactor.findUnique({ where: { userId: s.userId } });
  if (factor?.active) {
    const proof = await db.mfaSessionProof.findUnique({ where: { id: s.id } });
    if (
      !proof ||
      proof.userId !== s.userId ||
      proof.factorVersion !== factor.version
    )
      throw unauthorized();
  }
  return s;
}
export async function withActor(db, auth, fn, { identityOnly = false } = {}) {
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${auth.userId}::uuid FOR UPDATE`;
      const session = await activeSession(tx, auth.hash);
      if (session.userId !== auth.userId) throw unauthorized();
      if (!identityOnly && (await enrollmentRequired(tx, auth.userId)))
        throw enrollmentError();
      await tx.authSession.update({
        where: { tokenHash: auth.hash },
        data: { lastSeenAt: new Date() },
      });
      return fn(tx);
    },
    { timeout: 10000 },
  );
}
// Only identity/enrollment/session-management services may use this restricted path.
export const withIdentityActor = (db, auth, fn) =>
  withActor(db, auth, fn, { identityOnly: true });
export async function workspaceAccess(
  tx,
  userId,
  workspaceId,
  write = false,
  owner = false,
) {
  // The same lock orders membership changes and domain writes, including revocation races.
  const found =
    await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${workspaceId}::uuid AND status='active' FOR UPDATE`;
  if (!found.length) throw missing();
  const m = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!m || m.status !== 'active') throw missing();
  if ((owner && m.role !== 'owner') || (write && m.role === 'viewer'))
    throw new ApiError(
      403,
      'FORBIDDEN',
      'This operation is not permitted for your workspace role.',
    );
  return m;
}
export const publicUser = (u) => ({
  id: u.id,
  fullName: u.fullName,
  email: u.email,
  preferences: u.preferences,
});
export async function sessionUser(tx, user) {
  const memberships = await tx.workspaceMember.count({
    where: {
      userId: user.id,
      status: 'active',
      workspace: { status: 'active' },
    },
  });
  return {
    ...publicUser(user),
    onboardingComplete: memberships > 0,
    ...((await enrollmentRequired(tx, user.id))
      ? { enrollmentRequired: true }
      : {}),
  };
}
