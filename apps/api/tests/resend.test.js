import { it, expect, vi } from 'vitest';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { emailConfig } from '../src/notifications/config.js';
import { resendAdapter } from '../src/notifications/providers/resend.js';
import { resolveTransport } from '../src/notifications/transport.js';
import { verifyResendWebhook } from '../src/notifications/providers/resend-webhook.js';
import { identityMessage } from '../src/notifications/templates.js';
const config = {
  enabled: true,
  apiKey: 're_fictional_credential_for_tests',
  from: 'security@fictional.example.test',
};
const message = () => ({
  from: config.from,
  to: 'recipient@example.test',
  subject: 'Account security',
  text: 'Fictional text',
  html: '<p>Fictional text</p>',
  idempotencyKey: randomUUID(),
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 60000),
});
const response = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
it('disabled provider never invokes HTTP, even with a configured credential', async () => {
  const fetchImpl = vi.fn();
  const a = resendAdapter({ ...config, enabled: false }, { fetchImpl });
  await expect(a.send(message())).rejects.toMatchObject({
    category: 'permanent',
  });
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(resolveTransport({ email: { enabled: false } })).toBe(null);
});
it('provider selection does not activate sending and limits are conservative', () => {
  const c = emailConfig({
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: config.apiKey,
  });
  expect(c.enabled).toBe(false);
  expect(c.dailySoft).toBe(80);
  expect(c.monthlySoft).toBe(2400);
  expect(c.dailyHard).toBe(100);
});
it.each([
  { EMAIL_SENDING_ENABLED: 'yes' },
  { EMAIL_PROVIDER: 'smtp' },
  { EMAIL_DAILY_HARD_LIMIT: '101' },
  { EMAIL_MONTHLY_HARD_LIMIT: '3001' },
  { EMAIL_DAILY_SOFT_LIMIT: '0' },
  { EMAIL_SENDING_ENABLED: 'true' },
  { RESEND_WEBHOOK_SECRET: 'private-invalid' },
])('invalid provider configuration fails closed: %j', (c) => {
  expect(() => emailConfig(c)).toThrow();
});
it('activation requires all attestations, keys, sender and disabled tracking', () => {
  const c = {
    EMAIL_PROVIDER: 'resend',
    EMAIL_SENDING_ENABLED: 'true',
    EMAIL_ACTIVATION_APPROVED: 'yes',
    EMAIL_DOMAIN_VERIFIED: 'yes',
    EMAIL_TRACKING_DISABLED: 'yes',
    RESEND_API_KEY: config.apiKey,
    RESEND_FROM_EMAIL: 'security@auth.fixture-domain.dev',
    RESEND_WEBHOOK_SECRET: 'whsec_' + randomBytes(32).toString('base64'),
  };
  expect(emailConfig(c).enabled).toBe(true);
  for (const key of [
    'EMAIL_ACTIVATION_APPROVED',
    'EMAIL_DOMAIN_VERIFIED',
    'EMAIL_TRACKING_DISABLED',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'RESEND_WEBHOOK_SECRET',
  ]) {
    const d = { ...c };
    delete d[key];
    expect(() => emailConfig(d)).toThrow();
  }
  expect(() =>
    emailConfig({ ...c, RESEND_FROM_EMAIL: 'bad\r\n@sender.dev' }),
  ).toThrow();
});
it('acceptance returns only a normalized provider identifier and reuses identical request bytes', async () => {
  const id = randomUUID(),
    fetchImpl = vi.fn(async () =>
      response(
        200,
        { id },
        { 'x-resend-daily-quota': '5', 'x-resend-monthly-quota': '25' },
      ),
    );
  const adapter = resendAdapter(config, { fetchImpl }),
    m = message();
  const r = await adapter.send(m);
  await adapter.send(m);
  expect(r).toMatchObject({
    accepted: true,
    provider: 'resend',
    messageId: id,
    usage: { daily: 5, monthly: 25 },
  });
  expect(r.delivered).toBeUndefined();
  expect(fetchImpl.mock.calls[0][0]).toBe('https://api.resend.com/emails');
  expect(fetchImpl.mock.calls[0][1].headers['Idempotency-Key']).toBe(
    m.idempotencyKey,
  );
  expect(fetchImpl.mock.calls[0][1].body).toBe(fetchImpl.mock.calls[1][1].body);
  expect(fetchImpl.mock.calls[0][1].redirect).toBe('error');
});
it.each([400, 401, 403, 404, 409, 422])(
  'permanent HTTP %i errors omit sensitive provider data',
  async (status) => {
    const a = resendAdapter(config, {
      fetchImpl: async () =>
        response(status, {
          name: 'validation_error',
          message: 'SECRET URL TOKEN',
        }),
    });
    await expect(a.send(message())).rejects.toMatchObject({
      category: 'permanent',
      message: 'Email provider request failed',
    });
  },
);
it.each([429, 500, 502, 503])(
  'retryable HTTP %i errors normalize Retry-After and quota headers',
  async (status) => {
    const a = resendAdapter(config, {
      fetchImpl: async () =>
        response(
          status,
          { name: 'rate_limit_exceeded' },
          {
            'retry-after': '120',
            'ratelimit-remaining': '0',
            'ratelimit-reset': '140',
            'x-resend-daily-quota': '80',
          },
        ),
    });
    await expect(a.send(message())).rejects.toMatchObject({
      category: 'temporary',
      retryAfterMs: 140000,
      usage: { daily: 80 },
    });
  },
);
it.each(['daily_quota_exceeded', 'monthly_quota_exceeded'])(
  'quota response %s stops repeated provider attempts',
  async (name) => {
    const a = resendAdapter(config, {
      fetchImpl: async () => response(429, { name }),
    });
    await expect(a.send(message())).rejects.toMatchObject({
      quota: name.startsWith('daily') ? 'day' : 'month',
    });
  },
);
it('same-key different-payload conflict is permanent but in-flight key conflict is retryable', async () => {
  for (const [name, category] of [
    ['invalid_idempotent_request', 'permanent'],
    ['concurrent_idempotent_requests', 'temporary'],
  ]) {
    const a = resendAdapter(config, {
      fetchImpl: async () => response(409, { name }),
    });
    await expect(a.send(message())).rejects.toMatchObject({ category });
  }
});
it('network failures are safe and retryable', async () => {
  const a = resendAdapter(config, {
    fetchImpl: async () => {
      throw new Error('secret DNS details');
    },
  });
  await expect(a.send(message())).rejects.toMatchObject({
    category: 'temporary',
    message: 'Email provider request failed',
  });
});
it('cancellation is classified without leaking the abort reason', async () => {
  const c = new AbortController();
  c.abort('SECRET');
  const a = resendAdapter(config, {
    fetchImpl: async (_u, { signal }) => {
      signal.throwIfAborted();
    },
  });
  await expect(
    a.send({ ...message(), signal: c.signal }),
  ).rejects.toMatchObject({ category: 'timeout' });
});
it.each([{}, { id: 'malformed' }])(
  'malformed acceptance never means delivered: %j',
  async (body) => {
    const a = resendAdapter(config, {
      fetchImpl: async () => response(200, body),
    });
    await expect(a.send(message())).rejects.toMatchObject({
      category: 'temporary',
    });
  },
);
it('invalid JSON and oversized response bodies fail safely', async () => {
  for (const body of ['not json', 'x'.repeat(17000)]) {
    const a = resendAdapter(config, {
      fetchImpl: async () => new Response(body),
    });
    await expect(a.send(message())).rejects.toMatchObject({
      category: 'temporary',
    });
  }
});
it('expired, over-retention and invalid destination messages never call HTTP', async () => {
  const fetchImpl = vi.fn(),
    a = resendAdapter(config, { fetchImpl });
  for (const patch of [
    { expiresAt: new Date(0) },
    { createdAt: new Date(Date.now() - 25 * 3600000) },
    { to: 'x\r\n@example.test' },
    { from: 'other@example.test' },
  ])
    await expect(a.send({ ...message(), ...patch })).rejects.toMatchObject({
      category: 'permanent',
    });
  expect(fetchImpl).not.toHaveBeenCalled();
});
it('provider-neutral templates escape dynamic link characters and have no tracking resources', () => {
  const m = identityMessage(
    { webOrigin: 'https://finance.example.test' },
    {
      type: 'reset',
      email: 'recipient@example.test',
      token: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 60000),
    },
  );
  expect(m.text.split('\n')[1]).toContain('#token=');
  expect(m.text).toContain('expires at');
  expect(m.html).not.toMatch(/<img|<script|tracking/i);
  expect(m.html).toContain('lang="en"');
});
it('test adapters cannot be activated through production injection', () => {
  expect(() =>
    resolveTransport(
      { nodeEnv: 'production' },
      { kind: 'test', send: () => {} },
    ),
  ).toThrow('isolated test');
});
const signed = (patch = {}) => {
  const secret = 'whsec_' + randomBytes(32).toString('base64'),
    body = {
      type: 'email.delivered',
      created_at: new Date().toISOString(),
      data: { email_id: randomUUID() },
      ...patch,
    },
    raw = Buffer.from(JSON.stringify(body)),
    headers = {
      'svix-id': 'msg_' + randomUUID(),
      'svix-timestamp': String(Math.floor(Date.now() / 1000)),
    };
  headers['svix-signature'] =
    'v1,' +
    createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
      .update(`${headers['svix-id']}.${headers['svix-timestamp']}.`)
      .update(raw)
      .digest('base64');
  return { secret, raw, headers };
};
it('valid raw-body Svix signatures normalize provider event types', () => {
  for (const type of [
    'email.sent',
    'email.delivered',
    'email.delivery_delayed',
    'email.failed',
    'email.bounced',
    'email.suppressed',
    'email.complained',
  ]) {
    const s = signed({ type });
    expect(verifyResendWebhook(s.raw, s.headers, s.secret).provider).toBe(
      'resend',
    );
  }
});
it('tampered, missing, wrong-key and stale webhook signatures are rejected', () => {
  const s = signed();
  for (const [raw, headers, secret, now] of [
    [Buffer.concat([s.raw, Buffer.from(' ')]), s.headers, s.secret],
    [s.raw, {}, s.secret],
    [s.raw, s.headers, 'whsec_' + randomBytes(32).toString('base64')],
    [s.raw, s.headers, s.secret, Date.now() + 301000],
  ])
    expect(() => verifyResendWebhook(raw, headers, secret, now)).toThrow(
      'Invalid delivery event',
    );
});
it('signed malformed or unsupported webhook payloads are rejected', () => {
  for (const patch of [
    { data: {} },
    { type: 'email.opened' },
    { created_at: 'invalid' },
  ]) {
    const s = signed(patch);
    expect(() => verifyResendWebhook(s.raw, s.headers, s.secret)).toThrow();
  }
});
it('adapter rejects missing credentials before any network operation', () => {
  const fetchImpl = vi.fn();
  expect(() =>
    resendAdapter({ ...config, apiKey: undefined }, { fetchImpl }),
  ).toThrow('Email provider request failed');
  expect(fetchImpl).not.toHaveBeenCalled();
});
it('generic identity delivery accepts a replacement test adapter without provider response coupling', async () => {
  const { identityDelivery } = await import('../src/security/identity-mail.js');
  const send = vi.fn(async () => ({
    accepted: true,
    provider: 'replacement',
    messageId: randomUUID(),
  }));
  const delivery = identityDelivery(
    { nodeEnv: 'test', webOrigin: 'https://finance.example.test' },
    { kind: 'test', name: 'replacement', send },
  );
  expect(delivery.provider).toBe('replacement');
  expect(
    await delivery.send({
      type: 'verify',
      email: 'recipient@example.test',
      token: 'a'.repeat(64),
      idempotencyKey: randomUUID(),
    }),
  ).toMatchObject({ accepted: true, provider: 'replacement' });
  expect(send).toHaveBeenCalledOnce();
});
it('signed inherited-property and non-string event names never become delivery states', () => {
  for (const type of [
    'constructor',
    '__proto__',
    'toString',
    ['email.delivered'],
  ]) {
    const s = signed({ type });
    expect(() => verifyResendWebhook(s.raw, s.headers, s.secret)).toThrow(
      'Invalid delivery event',
    );
  }
});
