import { ApiError } from '../validation/contracts.js';
export function mfaPolicy(source = process.env) {
  const mode = source.MFA_ENFORCEMENT ?? 'off';
  const ids = (source.MFA_REQUIRED_USER_IDS || '').split(',').filter(Boolean);
  if (
    !['off', 'cohort', 'all'].includes(mode) ||
    ids.some(
      (id) =>
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
          id,
        ),
    ) ||
    (mode === 'cohort' && !ids.length) ||
    (mode !== 'cohort' && ids.length)
  )
    throw new Error('Invalid MFA enforcement configuration');
  return { mode, ids: new Set(ids.map((id) => id.toLowerCase())) };
}
export function requiresMfa(userId, source = process.env) {
  const policy = mfaPolicy(source);
  return policy.mode === 'all' || policy.ids.has(userId.toLowerCase());
}
export async function enrollmentRequired(db, userId) {
  return (
    requiresMfa(userId) &&
    !(await db.mfaFactor.findUnique({ where: { userId } }))?.active
  );
}
export function enrollmentError() {
  return new ApiError(
    403,
    'MFA_ENROLLMENT_REQUIRED',
    'Enroll an authenticator in Account security before accessing financial records.',
  );
}
