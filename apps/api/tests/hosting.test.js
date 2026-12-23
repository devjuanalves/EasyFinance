import { it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { parseEnv } from '../src/config/env.js';
import { connectionOptions } from '../src/db/connection.js';
import { createApp } from '../src/app.js';
import { runWorkerLoop } from '../src/notifications/loop.js';
const production = () => ({
  NODE_ENV: 'production',
  APP_ENV: 'staging',
  API_MODE: 'api',
  WEB_ORIGIN: 'https://finance.example.test',
  PUBLIC_API_ORIGIN: 'https://finance.example.test',
  SERVE_WEB: 'true',
  IDENTITY_RATE_SECRET: randomBytes(32).toString('hex'),
  OUTBOX_KEY_ID: 'current',
  OUTBOX_KEYS_JSON: JSON.stringify({
    current: randomBytes(32).toString('hex'),
  }),
});
it('keeps localhost defaults and supports explicit container host and platform PORT', () => {
  expect(parseEnv({})).toMatchObject({
    host: '127.0.0.1',
    port: 3001,
    trustedProxies: false,
  });
  expect(parseEnv({ API_HOST: '0.0.0.0', PORT: '8080' })).toMatchObject({
    host: '0.0.0.0',
    port: 8080,
  });
  expect(() => parseEnv({ API_HOST: 'public.example' })).toThrow();
});
it('requires an explicit same-origin persistent production build and strong keys', () => {
  expect(parseEnv(production())).toMatchObject({
    apiMode: 'api',
    serveWeb: true,
    appEnv: 'staging',
  });
  for (const patch of [
    { APP_ENV: '' },
    { API_MODE: 'demo' },
    { PUBLIC_API_ORIGIN: 'https://other.test' },
    { SERVE_WEB: 'false' },
    { OUTBOX_KEYS_JSON: '' },
    { IDENTITY_RATE_SECRET: 'a'.repeat(64) },
    { OUTBOX_KEYS_JSON: JSON.stringify({ current: '0'.repeat(64) }) },
  ])
    expect(() => parseEnv({ ...production(), ...patch })).toThrow();
});
it('rejects blanket, numeric and malformed proxy trust', () => {
  for (const value of [
    'true',
    '1',
    '0.0.0.0/0',
    '::/0',
    'loopback',
    '10.0.0.1/999',
  ])
    expect(() => parseEnv({ TRUSTED_PROXY_CIDRS: value })).toThrow();
});
it('ignores spoofed forwarding headers from an untrusted peer and bounds trusted chains', async () => {
  for (const [cidrs, expected] of [
    [undefined, '127.0.0.1'],
    ['127.0.0.1/32,::1/128', '203.0.113.8'],
  ]) {
    const config = parseEnv({ TRUSTED_PROXY_CIDRS: cidrs });
    const actual = createApp({ config });
    const probe = express();
    probe.set('trust proxy', actual.get('trust proxy fn'));
    probe.get('/', (req, res) => res.json({ ip: req.ip, secure: req.secure }));
    const res = await request(probe)
      .get('/')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.8')
      .set('X-Forwarded-Proto', 'https');
    expect(res.body.ip.replace('::ffff:', '')).toBe(expected);
    expect(res.body.secure).toBe(Boolean(cidrs));
  }
});
it('requires exact approved production database identity and verified TLS', () => {
  const base = {
    NODE_ENV: 'production',
    APP_ENV: 'staging',
    DATABASE_RUNTIME_APPROVED: 'yes',
    DATABASE_EXPECTED_HOST: 'db.example.test',
    DATABASE_EXPECTED_NAME: 'finance',
    API_DATABASE_URL:
      'postgresql://restricted:fictional-long-password@db.example.test/finance',
  };
  expect(connectionOptions(base)).toMatchObject({
    ssl: { rejectUnauthorized: true },
    max: 10,
    statement_timeout: 10000,
    idle_in_transaction_session_timeout: 15000,
  });
  expect(
    connectionOptions({ ...base, DATABASE_CA_PEM: 'operator CA' }).ssl,
  ).toEqual({ rejectUnauthorized: true, ca: 'operator CA' });
  expect(() =>
    connectionOptions({
      ...base,
      DATABASE_CA_PEM: 'CA',
      DATABASE_CA_FILE: '/unused',
    }),
  ).toThrow();
  for (const patch of [
    { DATABASE_RUNTIME_APPROVED: '' },
    { DATABASE_EXPECTED_HOST: 'other.test' },
    { DATABASE_EXPECTED_NAME: 'other' },
    { API_DATABASE_URL: base.API_DATABASE_URL + '?sslmode=disable' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { DB_POOL_MAX: '999' },
    {
      API_DATABASE_URL: base.API_DATABASE_URL.replace('restricted', 'postgres'),
    },
  ])
    expect(() => connectionOptions({ ...base, ...patch })).toThrow();
  expect(() =>
    connectionOptions({
      API_DATABASE_URL: base.API_DATABASE_URL,
      EASYFINANCE_DISPOSABLE_DB: 'yes',
    }),
  ).toThrow();
});
it('drains an in-flight worker batch on abort without overlapping or starting another', async () => {
  let complete;
  const worker = {
      runOnce: vi.fn(
        () =>
          new Promise((r) => {
            complete = r;
          }),
      ),
      stop: vi.fn(async () => {}),
    },
    c = new AbortController();
  const work = runWorkerLoop({ worker, signal: c.signal });
  c.abort();
  expect(worker.stop).toHaveBeenCalledTimes(1);
  complete();
  await work;
  expect(worker.runOnce).toHaveBeenCalledTimes(1);
  expect(worker.stop).toHaveBeenCalledTimes(2);
});
it('reports database failure safely and aborts an idle poll immediately', async () => {
  const c = new AbortController(),
    report = vi.fn(() => c.abort());
  const worker = {
    runOnce: vi.fn(async () => {
      throw new Error('private database password');
    }),
    stop: vi.fn(async () => {}),
  };
  await runWorkerLoop({ worker, signal: c.signal, report });
  expect(report).toHaveBeenCalledWith('email_worker_unavailable');
  expect(JSON.stringify(report.mock.calls)).not.toContain('private');
  expect(worker.stop).toHaveBeenCalledTimes(2);
});
