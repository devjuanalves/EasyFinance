import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRuntimeClient } from '../src/db/runtime.js';
import { authentication } from '../src/services/auth.js';
import { mfaService } from '../src/services/mfa.js';
import { tokenHash } from '../src/security/http.js';
import { totp } from '../src/security/mfa.js';
import { activeSession } from '../src/repositories/access.js';
const db = createRuntimeClient(),
  other = createRuntimeClient();
const keys = {
  MFA_KEY_ID: 'test',
  MFA_KEYS_JSON: JSON.stringify({ test: randomBytes(32).toString('hex') }),
};
const password = 'Fictional MFA integration passphrase';
const service = mfaService(db, keys);
after(async () => {
  await db.$disconnect();
  await other.$disconnect();
});
async function fixture(enabled = false) {
  const email = `mfa-${randomUUID()}@example.test`,
    auth = authentication(db);
  await auth.register({ email, password, fullName: 'MFA Fictional' });
  const login = await auth.login({ email, password }),
    actor = { userId: login.user.id, hash: tokenHash(login.token) };
  const f = { email, auth, actor };
  if (enabled) {
    f.enroll = await service.begin(actor, { currentPassword: password });
    f.codes = (
      await service.activate(actor, {
        currentPassword: password,
        code: totp(f.enroll.manualKey).generate(),
      })
    ).recoveryCodes;
  }
  return f;
}
async function signIn(f, index = 0) {
  const c = await f.auth.login({ email: f.email, password });
  const l = await service.complete(c.challenge, f.codes[index]);
  return { userId: l.user.id, hash: tokenHash(l.token) };
}
test('MFA enrollment remains inactive until valid proof; secret not redisplayed', async () => {
  const f = await fixture(),
    e = await service.begin(f.actor, { currentPassword: password });
  assert.match(e.qr, /^data:image\/png;base64,/);
  assert.match(e.uri, /^otpauth:/);
  const status = await service.status(f.actor);
  assert.equal(status.enabled, false);
  assert.equal(status.pending, true);
  assert.ok(!JSON.stringify(status).includes(e.manualKey));
  await assert.rejects(
    service.activate(f.actor, { currentPassword: password, code: 'invalid' }),
  );
  const result = await service.activate(f.actor, {
    currentPassword: password,
    code: totp(e.manualKey).generate(),
  });
  assert.equal(result.recoveryCodes.length, 10);
  assert.equal(new Set(result.recoveryCodes).size, 10);
  await assert.rejects(activeSession(db, f.actor.hash));
  const stored = await db.mfaRecoveryCode.findMany({
    where: { userId: f.actor.userId },
  });
  assert.ok(!JSON.stringify(stored).includes(result.recoveryCodes[0]));
});
test('pending challenge cannot authenticate or create a session; password-only login never bypasses MFA', async () => {
  const f = await fixture(true),
    before = await db.authSession.count({ where: { userId: f.actor.userId } }),
    c = await f.auth.login({ email: f.email, password });
  assert.equal(c.mfaRequired, true);
  assert.equal(c.token, undefined);
  assert.equal(c.user, undefined);
  assert.equal(
    await db.authSession.count({ where: { userId: f.actor.userId } }),
    before,
  );
  await assert.rejects(activeSession(db, tokenHash(c.challenge)));
  const l = await service.complete(c.challenge, f.codes[0]);
  assert.ok(await activeSession(db, tokenHash(l.token)));
  await assert.rejects(service.complete(c.challenge, f.codes[1]));
});
test('recovery consumption is atomic across independent connections', async () => {
  const f = await fixture(true),
    a = await f.auth.login({ email: f.email, password }),
    b = await f.auth.login({ email: f.email, password });
  const results = await Promise.allSettled([
    service.complete(a.challenge, f.codes[0]),
    mfaService(other, keys).complete(b.challenge, f.codes[0]),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(
    await db.mfaRecoveryCode.count({
      where: { userId: f.actor.userId, usedAt: { not: null } },
    }),
    1,
  );
});
test('enrollment rejects expiry, cross-user activation and concurrent duplicate enrollment', async () => {
  const f = await fixture(),
    g = await fixture();
  const outcomes = await Promise.allSettled([
    service.begin(f.actor, { currentPassword: password }),
    mfaService(other, keys).begin(f.actor, { currentPassword: password }),
  ]);
  assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
  const e = outcomes.find((x) => x.status === 'fulfilled').value;
  await assert.rejects(
    service.activate(g.actor, {
      currentPassword: password,
      code: totp(e.manualKey).generate(),
    }),
  );
  await db.mfaFactor.update({
    where: { userId: f.actor.userId },
    data: { pendingUntil: new Date(Date.now() - 1) },
  });
  await assert.rejects(
    service.activate(f.actor, {
      currentPassword: password,
      code: totp(e.manualKey).generate(),
    }),
  );
});
test('challenge failures commit attempt counts and reject expired challenges', async () => {
  const f = await fixture(true),
    c = await f.auth.login({ email: f.email, password });
  for (let i = 0; i < 5; i++)
    await assert.rejects(service.complete(c.challenge, 'invalid'));
  assert.equal(
    (
      await db.mfaChallenge.findUnique({
        where: { tokenHash: tokenHash('mfa:' + c.challenge) },
      })
    ).attempts,
    5,
  );
  await assert.rejects(service.complete(c.challenge, f.codes[0]));
  const fresh = await f.auth.login({ email: f.email, password });
  await db.mfaChallenge.update({
    where: { tokenHash: tokenHash('mfa:' + fresh.challenge) },
    data: {
      createdAt: new Date(Date.now() - 600000),
      expiresAt: new Date(Date.now() - 1),
    },
  });
  await assert.rejects(service.complete(fresh.challenge, f.codes[0]));
});
test('accepted TOTP enrollment step cannot be replayed for login', async () => {
  const f = await fixture(true),
    c = await f.auth.login({ email: f.email, password });
  await assert.rejects(
    service.complete(c.challenge, totp(f.enroll.manualKey).generate()),
  );
});
test('recovery rotation revokes sessions and old recovery codes', async () => {
  const f = await fixture(true),
    actor = await signIn(f);
  const result = await service.rotateRecovery(actor, {
    currentPassword: password,
    code: f.codes[1],
  });
  await assert.rejects(activeSession(db, actor.hash));
  const c = await f.auth.login({ email: f.email, password });
  await assert.rejects(service.complete(c.challenge, f.codes[2]));
  assert.ok(
    (await service.complete(c.challenge, result.recoveryCodes[0])).token,
  );
});
test('removal requires both fresh password and factor proof; disabling revokes sessions', async () => {
  const f = await fixture(true),
    actor = await signIn(f);
  await assert.rejects(
    service.disable(actor, {
      currentPassword: 'wrong password',
      code: f.codes[1],
    }),
  );
  await assert.rejects(
    service.disable(actor, { currentPassword: password, code: 'bad' }),
  );
  assert.equal(
    (
      await service.disable(actor, {
        currentPassword: password,
        code: f.codes[1],
      })
    ).disabled,
    true,
  );
  await assert.rejects(activeSession(db, actor.hash));
  assert.ok((await f.auth.login({ email: f.email, password })).token);
});
test('replacement keeps old factor until new proof; then invalidates old factor generation', async () => {
  const f = await fixture(true),
    actor = await signIn(f),
    pendingLogin = await f.auth.login({ email: f.email, password });
  const e = await service.begin(actor, {
    currentPassword: password,
    code: f.codes[1],
  });
  assert.equal((await service.status(actor)).enabled, true);
  await service.activate(actor, {
    currentPassword: password,
    code: totp(e.manualKey).generate(),
  });
  await assert.rejects(service.complete(pendingLogin.challenge, f.codes[2]));
  await assert.rejects(activeSession(db, actor.hash));
});
test('persistent per-account attempts span service connections', async () => {
  const f = await fixture();
  for (let i = 0; i < 20; i++)
    await assert.rejects(
      (i % 2 ? service : mfaService(other, keys)).begin(f.actor, {
        currentPassword: 'incorrect passphrase',
      }),
    );
  await assert.rejects(service.begin(f.actor, { currentPassword: password }), {
    code: 'RATE_LIMITED',
  });
});
test('missing encryption keys fail closed without activating enrollment', async () => {
  const f = await fixture();
  await assert.rejects(
    mfaService(db, {}).begin(f.actor, { currentPassword: password }),
    { code: 'MFA_UNAVAILABLE' },
  );
  assert.equal(
    await db.mfaFactor.findUnique({ where: { userId: f.actor.userId } }),
    null,
  );
});

test('password reset keeps MFA enabled and invalidates earlier pending challenges', async () => {
  const { identityService } = await import('../src/services/identity.js');
  const f = await fixture(true),
    c = await f.auth.login({ email: f.email, password }),
    raw = randomBytes(32).toString('hex');
  await db.passwordResetToken.create({
    data: {
      userId: f.actor.userId,
      tokenHash: tokenHash('reset:' + raw),
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  await identityService(db, { webOrigin: 'http://localhost:5173' }).reset(
    raw,
    password + ' changed',
  );
  assert.ok(
    (await db.mfaFactor.findUnique({ where: { userId: f.actor.userId } }))
      .active,
  );
  await assert.rejects(service.complete(c.challenge, f.codes[0]));
  const next = await f.auth.login({
    email: f.email,
    password: password + ' changed',
  });
  assert.equal(next.mfaRequired, true);
  assert.ok((await service.complete(next.challenge, f.codes[0])).token);
});
test('independent instances cannot accept one TOTP step twice', async () => {
  const f = await fixture(true);
  // Model an enrollment completed in a prior step without sleeping or changing server time.
  await db.mfaFactor.update({
    where: { userId: f.actor.userId },
    data: { lastStep: BigInt(Math.floor(Date.now() / 30000) - 2) },
  });
  const a = await f.auth.login({ email: f.email, password }),
    b = await f.auth.login({ email: f.email, password }),
    code = totp(f.enroll.manualKey).generate();
  const results = await Promise.allSettled([
    service.complete(a.challenge, code),
    mfaService(other, keys).complete(b.challenge, code),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});
test('MFA HTTP boundaries require authentication and CSRF and reject client assurance flags', async () => {
  const { default: request } = await import('supertest');
  const { createApp } = await import('../src/app.js');
  const config = {
    nodeEnv: 'test',
    apiMode: 'api',
    webOrigin: 'http://localhost:5173',
    identityRateSecret: randomBytes(32).toString('hex'),
  };
  const app = createApp({ db, config }),
    f = await fixture();
  assert.equal((await request(app).get('/api/v1/auth/mfa')).status, 401);
  assert.equal(
    (
      await request(app)
        .post('/api/v1/auth/mfa/enroll')
        .send({ currentPassword: password })
    ).status,
    403,
  );
  const r = await request(app)
    .post('/api/v1/auth/login')
    .set('Origin', config.webOrigin)
    .set('X-EasyFinance-CSRF', '1')
    .send({ email: f.email, password, mfaVerified: true });
  assert.equal(r.status, 400);
});

test('MFA repository rejects a session bound to a different account', async () => {
  const f = await fixture(),
    g = await fixture();
  await assert.rejects(
    service.begin(
      { userId: f.actor.userId, hash: g.actor.hash },
      { currentPassword: password },
    ),
    { code: 'UNAUTHENTICATED' },
  );
  assert.equal(
    await db.mfaFactor.findUnique({ where: { userId: f.actor.userId } }),
    null,
  );
});
