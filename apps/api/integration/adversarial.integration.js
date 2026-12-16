import 'dotenv/config';
import { assessmentTarget } from '../../../scripts/security/target.js';
assessmentTarget();
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createRuntimeClient, diagnoseRuntime } from '../src/db/runtime.js';
import { disposableClient } from '../../../database/scripts/client.js';
const db = createRuntimeClient(),
  admin = disposableClient();
const config = { webOrigin: 'http://localhost:5173', nodeEnv: 'test' };
const app = createApp({ db, config });
let owner, stranger, wid, account;
const call = (actor, method, path, body) => {
  const agent = request(app);
  let r = agent[method]('/api/v1' + path)
    .set('Origin', config.webOrigin)
    .set('X-EasyFinance-CSRF', '1');
  if (actor) r = r.set('Cookie', actor.cookie);
  return body === undefined ? r : r.send(body);
};
async function identity() {
  const email = `adversarial-${randomUUID()}@example.test`,
    password = 'Fictional-assessment-password!';
  await call(null, 'post', '/auth/register', {
    email,
    password,
    fullName: 'Fictional assessment',
  }).expect(200);
  const r = await call(null, 'post', '/auth/login', { email, password }).expect(
    200,
  );
  return {
    id: r.body.data.id,
    cookie: r.headers['set-cookie'][0].split(';')[0],
  };
}
const root = () => `/workspaces/${wid}`;
const movement = () => ({
  id: randomUUID(),
  accountId: account.id,
  currency: 'AUD',
  date: '2026-11-19',
  description: 'Fictional assessment',
  type: 'expense',
  amountMinor: '-100',
});
async function snapshot() {
  return Promise.all(
    [
      'transaction',
      'invoice',
      'payment',
      'importBatch',
      'category',
      'activityLog',
      'workspaceMember',
    ].map((model) => admin[model].count({ where: { workspaceId: wid } })),
  );
}
before(async () => {
  await diagnoseRuntime(db);
  owner = await identity();
  stranger = await identity();
  wid = (
    await call(owner, 'post', '/onboarding', {
      workspaceName: 'Adversarial isolated fixture',
      currency: 'AUD',
    }).expect(200)
  ).body.data.id;
  account = (await call(owner, 'get', root() + '/accounts').expect(200)).body
    .data[0];
});
after(async () => {
  await Promise.all([db.$disconnect(), admin.$disconnect()]);
});
test('passive HTTP baseline exposes no server identity, private cache or credentialed wildcard CORS', async () => {
  for (const path of ['/api/health', '/api/ready', '/api/v1/auth/session']) {
    const r = await request(app)
      .get(path)
      .set('Origin', 'https://attacker.example.test');
    assert.equal(r.headers['x-powered-by'], undefined);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
    assert.match(r.headers['cache-control'], /no-store/);
    assert.notEqual(r.headers['access-control-allow-origin'], '*');
    assert.notEqual(
      r.headers['access-control-allow-origin'],
      'https://attacker.example.test',
    );
    assert(!JSON.stringify(r.body).includes('postgresql://'));
  }
});

for (const route of [
  '/accounts',
  '/categories',
  '/transactions?currency=AUD',
  '/invoices?currency=AUD',
  '/clients',
  '/imports',
  '/investments',
  '/settings',
  '/members',
  '/dashboard?currency=AUD&start=2026-11-01&end=2026-11-25',
  '/expenses/summary?currency=AUD',
  '/income/summary?currency=AUD',
]) {
  test(`cross-domain isolation ${route}`, async () => {
    const before = await snapshot();
    await call(null, 'get', root() + route).expect(401);
    const denied = await call(stranger, 'get', root() + route).expect(404);
    const absent = await call(
      stranger,
      'get',
      `/workspaces/${randomUUID()}` + route,
    ).expect(404);
    assert.deepEqual(denied.body.error, absent.body.error);
    assert.match(denied.body.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(await snapshot(), before);
  });
}
test('mass assignment and prototype keys cannot mutate tenant financial state', async () => {
  const before = await snapshot();
  for (const extra of [
    { workspaceId: randomUUID() },
    { createdById: stranger.id },
    { excludedAt: new Date().toISOString() },
    { source: 'bank' },
    { version: 99 },
    JSON.parse('{"__proto__":{"role":"owner"}}'),
    { constructor: { prototype: { role: 'owner' } } },
  ])
    await call(owner, 'post', root() + '/transactions', {
      ...movement(),
      ...extra,
    }).expect(400);
  assert.equal({}.role, undefined);
  assert.deepEqual(await snapshot(), before);
});
test('foreign account, currency and invalid money reject with no ledger or audit write', async () => {
  const before = await snapshot();
  for (const extra of [
    { accountId: randomUUID() },
    { currency: 'USD' },
    { amountMinor: '1e3' },
    { amountMinor: '-0.1' },
    { amountMinor: '-99999999999999999999999999999' },
  ])
    await call(owner, 'post', root() + '/transactions', {
      ...movement(),
      ...extra,
    }).expect(400);
  assert.deepEqual(await snapshot(), before);
});
test('cross-origin, missing CSRF and oversized payload fail before financial mutation', async () => {
  const before = await snapshot();
  for (const origin of ['https://attacker.example.test', 'null'])
    await request(app)
      .post('/api/v1' + root() + '/transactions')
      .set('Cookie', owner.cookie)
      .set('Origin', origin)
      .set('X-EasyFinance-CSRF', '1')
      .send(movement())
      .expect(403);
  await request(app)
    .post('/api/v1' + root() + '/transactions')
    .set('Cookie', owner.cookie)
    .set('Origin', config.webOrigin)
    .send(movement())
    .expect(403);
  const large = await call(owner, 'post', root() + '/transactions', {
    ...movement(),
    description: 'x'.repeat(110000),
  }).expect(413);
  assert(!JSON.stringify(large.body).includes('stack'));
  assert.deepEqual(await snapshot(), before);
});
test('SQL metacharacters stay data; unknown sort and duplicate query parameters reject', async () => {
  const before = await snapshot();
  await call(
    owner,
    'get',
    root() +
      '/transactions?currency=AUD&search=' +
      encodeURIComponent("' OR 1=1; --"),
  ).expect(200);
  await call(
    owner,
    'get',
    root() + '/transactions?currency=AUD&sort=DROP%20TABLE',
  ).expect(400);
  await call(
    owner,
    'get',
    root() + '/transactions?currency=AUD&currency=USD',
  ).expect(400);
  assert.deepEqual(await snapshot(), before);
});
test('mock cookie and revoked real cookie cannot access private records', async () => {
  await call(
    { cookie: 'easyfinance_session=demo-owner' },
    'get',
    root() + '/accounts',
  ).expect(401);
  await call(stranger, 'post', '/auth/logout', {}).expect(200);
  await call(stranger, 'get', '/auth/session').expect(401);
  await call(stranger, 'get', root() + '/accounts').expect(401);
});
