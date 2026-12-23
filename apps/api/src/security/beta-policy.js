import { createHash, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../validation/contracts.js';
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const denied = () =>
  new ApiError(
    403,
    'INVITATION_REQUIRED',
    'A valid invitation is required for this closed beta. Contact the beta operator.',
  );
export function betaPolicy(source = process.env) {
  const mode = source.BETA_MODE ?? 'off';
  if (
    !['off', 'closed'].includes(mode) ||
    (source.RAILWAY_ENVIRONMENT_ID && mode !== 'closed')
  )
    throw new Error('Railway requires closed beta configuration');
  if (mode === 'off') return { enabled: false, invitations: [] };
  if (source.MFA_ENFORCEMENT !== 'all')
    throw new Error('Closed beta requires MFA for all accounts');
  let invitations;
  try {
    invitations = JSON.parse(source.BETA_INVITATIONS_JSON || '[]');
  } catch {
    throw new Error('Invalid beta invitation configuration');
  }
  if (
    !Array.isArray(invitations) ||
    invitations.length > 10 ||
    invitations.some(
      (i) =>
        !i ||
        Object.keys(i).some(
          (k) => !['userId', 'email', 'tokenHash', 'expiresAt'].includes(k),
        ) ||
        !uuid.test(i.userId || '') ||
        typeof i.email !== 'string' ||
        i.email !== i.email.trim().toLowerCase() ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.email) ||
        !/^[a-f0-9]{64}$/.test(i.tokenHash || '') ||
        typeof i.expiresAt !== 'string' ||
        !Number.isFinite(Date.parse(i.expiresAt)),
    ) ||
    new Set(invitations.map((i) => i.userId)).size !== invitations.length ||
    new Set(invitations.map((i) => i.email)).size !== invitations.length
  )
    throw new Error('Invalid beta invitation configuration');
  const contacts = [source.BETA_SUPPORT_EMAIL, source.BETA_PRIVACY_EMAIL];
  if (
    invitations.length &&
    (source.BETA_CONTACTS_VERIFIED !== 'yes' ||
      contacts.some(
        (v) => typeof v !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      ))
  )
    throw new Error(
      'Invitations require verified support and privacy contacts',
    );
  return { enabled: true, invitations };
}
export function betaAccountAllowed(userId, source = process.env) {
  const policy = betaPolicy(source);
  return !policy.enabled || policy.invitations.some((i) => i.userId === userId);
}
export function publicBetaPolicy(source = process.env) {
  const policy = betaPolicy(source);
  const verified = source.BETA_CONTACTS_VERIFIED === 'yes';
  const contact = (value) =>
    verified &&
    typeof value === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
      ? value
      : null;
  return {
    enabled: policy.enabled,
    name: 'EasyFinance Private Beta',
    supportEmail: contact(source.BETA_SUPPORT_EMAIL),
    privacyEmail: contact(source.BETA_PRIVACY_EMAIL),
  };
}
export function invitationAccount(email, code, source = process.env) {
  const policy = betaPolicy(source);
  if (!policy.enabled) return null;
  const invitation = policy.invitations.find((i) => i.email === email);
  if (
    !invitation ||
    Date.parse(invitation.expiresAt) <= Date.now() ||
    typeof code !== 'string' ||
    !/^[a-f0-9]{64}$/.test(code)
  )
    throw denied();
  const digest = createHash('sha256')
    .update('beta:' + code)
    .digest();
  if (!timingSafeEqual(digest, Buffer.from(invitation.tokenHash, 'hex')))
    throw denied();
  return invitation.userId;
}
