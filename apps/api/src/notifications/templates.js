import { validAddress } from './config.js';
const escape = (v) =>
  v.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
export function identityMessage(config, { type, email, token, expiresAt }) {
  const origin = new URL(config.webOrigin);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.origin !== config.webOrigin ||
    !['reset', 'verify', 'change'].includes(type) ||
    !validAddress(email) ||
    !/^[a-f0-9]{64}$/.test(token)
  )
    throw new Error('Invalid identity message');
  const url = `${origin.origin}/${type === 'reset' ? 'reset-password' : 'verify-email'}#token=${token}`;
  const title =
    type === 'reset'
      ? 'Reset your EasyFinance password'
      : type === 'change'
        ? 'Confirm your new EasyFinance email'
        : 'Verify your EasyFinance email';
  const expiry = expiresAt
    ? `This single-use link expires at ${new Date(expiresAt).toISOString()}.`
    : 'This is a short-lived, single-use link.';
  const guidance =
    'If you did not request this action, ignore this message. Never share this link.';
  return {
    to: email,
    from: config.email?.from,
    subject: title,
    text: `${title}\n${url}\n${expiry}\n${guidance}`,
    html: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>${escape(title)}</title></head><body style="font-family:Arial,sans-serif;line-height:1.6;color:#1c1917;padding:24px"><main style="max-width:560px;margin:auto"><h1>EasyFinance</h1><h2>${escape(title)}</h2><p>Use the secure link below to complete your account request.</p><p><a href="${escape(url)}">Continue securely</a></p><p>${escape(expiry)}</p><p>${guidance}</p></main></body></html>`,
  };
}
