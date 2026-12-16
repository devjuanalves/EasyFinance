import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../validation/contracts.js';
const invalid = () =>
  new ApiError(400, 'WEBHOOK_INVALID', 'Invalid delivery event.');
const states = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delayed',
  'email.failed': 'failed',
  'email.bounced': 'bounced',
  'email.suppressed': 'suppressed',
  'email.complained': 'complained',
};
export function verifyResendWebhook(raw, headers, secret, now = Date.now()) {
  if (
    !Buffer.isBuffer(raw) ||
    raw.length > 32768 ||
    !/^whsec_[A-Za-z0-9+/]{32,}={0,2}$/.test(secret || '')
  )
    throw invalid();
  const id = headers['svix-id'],
    timestamp = headers['svix-timestamp'],
    signature = headers['svix-signature'];
  if (
    typeof id !== 'string' ||
    !/^[-A-Za-z0-9_]{1,128}$/.test(id) ||
    !/^\d{10}$/.test(timestamp || '') ||
    Math.abs(now - Number(timestamp) * 1000) > 300000 ||
    typeof signature !== 'string' ||
    signature.length > 2048
  )
    throw invalid();
  const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
    .update(`${id}.${timestamp}.`)
    .update(raw)
    .digest();
  const valid = signature.split(' ').some((s) => {
    const [v, b] = s.split(',');
    if (v !== 'v1' || !/^[A-Za-z0-9+/]{43}=$/.test(b || '')) return false;
    const actual = Buffer.from(b, 'base64');
    return (
      actual.length === expected.length && timingSafeEqual(expected, actual)
    );
  });
  if (!valid) throw invalid();
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    throw invalid();
  }
  const date = new Date(body?.created_at),
    messageId = body?.data?.email_id;
  if (
    typeof body?.type !== 'string' ||
    !Object.hasOwn(states, body.type) ||
    typeof messageId !== 'string' ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(messageId) ||
    !Number.isFinite(date.getTime()) ||
    date.getTime() > now + 300000
  )
    throw invalid();
  return { id, provider: 'resend', messageId, status: states[body.type], date };
}
