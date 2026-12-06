import { validAddress } from '../config.js';
export const providerFailure = (category, extra = {}) =>
  Object.assign(new Error('Email provider request failed'), {
    category,
    ...extra,
  });
const count = (headers, name) => {
  const s = headers.get(name);
  return s !== null &&
    /^\d+$/.test(s) &&
    Number.isSafeInteger(Number(s)) &&
    Number(s) <= 2147483647
    ? Number(s)
    : null;
};
export function providerUsage(headers) {
  const seconds = Number(headers.get('retry-after'));
  const date = Date.parse(headers.get('retry-after'));
  const reset = Number(headers.get('ratelimit-reset'));
  const delay =
    Number.isFinite(seconds) && seconds > 0
      ? seconds * 1000
      : Number.isFinite(date)
        ? Math.max(0, date - Date.now())
        : 0;
  return {
    daily: count(headers, 'x-resend-daily-quota'),
    monthly: count(headers, 'x-resend-monthly-quota'),
    retryAfterMs: Math.max(
      delay,
      headers.get('ratelimit-remaining') === '0' &&
        Number.isFinite(reset) &&
        reset > 0
        ? reset * 1000
        : 0,
    ),
  };
}
export function resendAdapter(config, { fetchImpl = globalThis.fetch } = {}) {
  if (
    config?.enabled &&
    (!/^re_[A-Za-z0-9_-]{20,}$/.test(config.apiKey || '') ||
      !validAddress(config.from))
  )
    throw providerFailure('permanent');
  return {
    name: 'resend',
    available: Boolean(config?.enabled),
    async send(message) {
      if (!config?.enabled) throw providerFailure('permanent');
      if (
        !validAddress(message.to) ||
        message.from !== config.from ||
        !validAddress(message.from) ||
        !/^[-a-zA-Z0-9_]{1,256}$/.test(message.idempotencyKey || '') ||
        typeof message.html !== 'string' ||
        typeof message.text !== 'string' ||
        typeof message.subject !== 'string' ||
        message.subject.length > 200 ||
        /[\r\n]/.test(message.subject)
      )
        throw providerFailure('permanent');
      if (
        !Number.isFinite(new Date(message.expiresAt).getTime()) ||
        new Date(message.expiresAt) <= new Date(Date.now() + 5000) ||
        !Number.isFinite(new Date(message.createdAt).getTime()) ||
        Date.now() - new Date(message.createdAt).getTime() >= 23 * 3600000
      )
        throw providerFailure('permanent');
      const signal = AbortSignal.any([
        ...(message.signal ? [message.signal] : []),
        AbortSignal.timeout(4500),
      ]);
      let response;
      try {
        response = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          redirect: 'error',
          signal,
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': message.idempotencyKey,
          },
          body: JSON.stringify({
            from: message.from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
          }),
        });
        // Bound response parsing; never include provider response text in exceptions/logs.
        const reader = response.body?.getReader();
        let text = '',
          size = 0;
        if (reader) {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.length;
            if (size > 16384) {
              await reader.cancel();
              throw providerFailure('temporary');
            }
            text += new TextDecoder().decode(part.value);
          }
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          throw providerFailure(
            response.status >= 400 &&
              response.status < 500 &&
              response.status !== 429
              ? 'permanent'
              : 'temporary',
            {
              usage: providerUsage(response.headers),
            },
          );
        }
        const usage = providerUsage(response.headers);
        if (!response.ok) {
          const quota =
            body.name === 'daily_quota_exceeded'
              ? 'day'
              : body.name === 'monthly_quota_exceeded'
                ? 'month'
                : null;
          const category =
            response.status === 429 ||
            response.status >= 500 ||
            body.name === 'concurrent_idempotent_requests'
              ? 'temporary'
              : 'permanent';
          throw providerFailure(category, {
            usage,
            configuration: response.status === 401 || response.status === 403,
            quota,
            retryAfterMs: Math.max(
              usage.retryAfterMs,
              response.status === 429 ? 60000 : 0,
            ),
          });
        }
        if (
          typeof body.id !== 'string' ||
          !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.id)
        )
          throw providerFailure('temporary', { usage });
        return {
          accepted: true,
          provider: 'resend',
          messageId: body.id,
          usage,
        };
      } catch (error) {
        if (error.category) throw error;
        throw providerFailure(signal.aborted ? 'timeout' : 'temporary');
      }
    },
  };
}
