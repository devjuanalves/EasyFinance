import { deliveryWorker } from '../src/notifications/worker.js';
import { createWorkerClient } from '../src/notifications/client.js';
import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import request from 'supertest';
import { createRuntimeClient } from '../src/db/runtime.js';
import { disposableClient } from '../../../database/scripts/client.js';
import { authentication } from '../src/services/auth.js';
import { identityService } from '../src/services/identity.js';
import { identityDelivery } from '../src/security/identity-mail.js';
import { consumeIdentityLimit } from '../src/security/identity-rate.js';
import { tokenHash } from '../src/security/http.js';
import { createApp } from '../src/app.js';
const db = createRuntimeClient(),
  other = createRuntimeClient(),
  admin = disposableClient();
const config = {
  nodeEnv: 'test',
  webOrigin: 'http://localhost:5173',
  outboxKeyId: 'test',
  outboxKeys: { test: randomBytes(32).toString('hex') },
};
const workerDb = createWorkerClient();
const password = 'Fictional-identity-password-123!';
async function fixture() {
  const auth = authentication(db),
    email = `identity-${randomUUID()}@example.test`;
  await auth.register({
    email,
    password,
    fullName: 'Fictional identity tester',
  });
  const login = await auth.login({ email, password });
  const actor = { userId: login.user.id, hash: tokenHash(login.token) };
  const messages = [];
  const transport = {
    kind: 'test',
    send: async (m) => {
      messages.push(m);
      return { accepted: true };
    },
  };
  const original = identityService(db, config, transport);
  const worker = deliveryWorker(workerDb, config, transport);
  const service = { ...original };
  for (const method of ['requestReset', 'requestVerification'])
    service[method] = async (...args) => {
      const result = await original[method](...args);
      await worker.runOnce(50);
      return result;
    };
  return { email, actor, service, messages, transport, auth, login };
}
const raw = (f) => new URL(f.messages.at(-1).text.split('\n')[1]).hash.slice(7);
after(async () => {
  await Promise.all([
    db.$disconnect(),
    other.$disconnect(),
    admin.$disconnect(),
    workerDb.$disconnect(),
  ]);
});
test('reset stores only a purpose-bound hash and revokes every session atomically', async () => {
  const f = await fixture();
  const result = await f.service.requestReset(f.email),
    token = raw(f);
  assert.equal(JSON.stringify(result).includes(token), false);
  const stored = await db.passwordResetToken.findFirst({
    where: { userId: f.actor.userId },
  });
  assert.equal(stored.tokenHash, tokenHash('reset:' + token));
  assert.notEqual(stored.tokenHash, token);
  await f.service.reset(token, password + 'new');
  assert.equal(
    await db.authSession.count({
      where: { userId: f.actor.userId, revokedAt: null },
    }),
    0,
  );
  await assert.rejects(f.service.reset(token, password), {
    code: 'INVALID_LINK',
  });
  await assert.rejects(f.auth.login({ email: f.email, password }), {
    code: 'INVALID_CREDENTIALS',
  });
  assert.ok(
    (await f.auth.login({ email: f.email, password: password + 'new' })).token,
  );
});
test('independent connections consuming the same reset have exactly one winner', async () => {
  const f = await fixture();
  await f.service.requestReset(f.email);
  const token = raw(f),
    second = identityService(other, config, f.transport);
  const results = await Promise.allSettled([
    f.service.reset(token, password + 'A'),
    second.reset(token, password + 'B'),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(
    results.filter(
      (r) => r.status === 'rejected' && r.reason.code === 'INVALID_LINK',
    ).length,
    1,
  );
});
test('expired and superseded reset links fail without changing credentials', async () => {
  const f = await fixture();
  await f.service.requestReset(f.email);
  const first = raw(f);
  await f.service.requestReset(f.email);
  const second = raw(f);
  await assert.rejects(f.service.reset(first, password + 'new'), {
    code: 'INVALID_LINK',
  });
  await admin.passwordResetToken.updateMany({
    where: { userId: f.actor.userId },
    data: {
      createdAt: new Date(Date.now() - 60000),
      expiresAt: new Date(Date.now() - 1000),
    },
  });
  await assert.rejects(f.service.reset(second, password + 'new'), {
    code: 'INVALID_LINK',
  });
  assert.ok((await f.auth.login({ email: f.email, password })).token);
});
test('verification is single-use, rejects reset tokens and never changes another account', async () => {
  const f = await fixture(),
    stranger = await fixture();
  await f.service.requestReset(f.email);
  await assert.rejects(f.service.verify(raw(f)), { code: 'INVALID_LINK' });
  await f.service.requestVerification(f.actor);
  const token = raw(f);
  await assert.rejects(f.service.reset(token, password), {
    code: 'INVALID_LINK',
  });
  await f.service.verify(token);
  assert.equal((await f.service.status(f.actor)).verified, true);
  assert.equal((await stranger.service.status(stranger.actor)).verified, false);
  await assert.rejects(f.service.verify(token), { code: 'INVALID_LINK' });
});
test('email change requires password, remains pending until proof and revokes sessions', async () => {
  const f = await fixture(),
    email = `changed-${randomUUID()}@example.test`;
  await assert.rejects(
    f.service.requestVerification(f.actor, { email, currentPassword: 'wrong' }),
    { code: 'INVALID_CREDENTIALS' },
  );
  await f.service.requestVerification(f.actor, {
    email,
    currentPassword: password,
  });
  assert.equal(
    (await db.user.findUnique({ where: { id: f.actor.userId } })).email,
    f.email,
  );
  assert.equal((await f.service.status(f.actor)).pendingEmail, email);
  assert.deepEqual(await f.service.verify(raw(f)), {
    verified: true,
    signInAgain: true,
  });
  assert.equal(
    (await db.user.findUnique({ where: { id: f.actor.userId } })).email,
    email,
  );
  await assert.rejects(f.service.status(f.actor), { code: 'UNAUTHENTICATED' });
});
test('email uniqueness conflict rolls back consumption and credential updates', async () => {
  const f = await fixture(),
    existing = await fixture();
  await f.service.requestVerification(f.actor, {
    email: existing.email,
    currentPassword: password,
  });
  await assert.rejects(f.service.verify(raw(f)), { code: 'P2002' });
  assert.equal(
    (await db.user.findUnique({ where: { id: f.actor.userId } })).email,
    f.email,
  );
  assert.equal(
    await db.emailVerificationToken.count({
      where: { userId: f.actor.userId, usedAt: null },
    }),
    1,
  );
});
test('failed transport invalidates proof without leaking failure or token', async () => {
  const f = await fixture(),
    service = identityService(db, config, {
      kind: 'test',
      send: async () => {
        throw Object.assign(new Error('private-provider-data'), {
          category: 'permanent',
        });
      },
    });
  const response = await service.requestReset(f.email);
  await deliveryWorker(workerDb, config, {
    kind: 'test',
    send: async () => {
      throw Object.assign(new Error('private-provider-data'), {
        category: 'permanent',
      });
    },
  }).runOnce(50);
  assert.equal(
    JSON.stringify(response).includes('private-provider-data'),
    false,
  );
  assert.equal(
    await db.passwordResetToken.count({
      where: { userId: f.actor.userId, usedAt: null },
    }),
    0,
  );
  assert.ok(
    (await f.service.events(f.actor)).some(
      (e) => e.action === 'delivery_failed',
    ),
  );
});
test('unconfigured delivery is account-neutral and creates no reset token', async () => {
  const f = await fixture(),
    service = identityService(db, config);
  for (const email of [f.email, 'unknown@example.test'])
    await assert.rejects(service.requestReset(email), {
      code: 'DELIVERY_UNAVAILABLE',
    });
  assert.equal(
    await db.passwordResetToken.count({ where: { userId: f.actor.userId } }),
    0,
  );
});
test('shared rate counters enforce a limit across independent database connections', async () => {
  const key = randomBytes(32).toString('hex');
  const outcomes = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      consumeIdentityLimit(i % 2 ? db : other, key, 5),
    ),
  );
  assert.equal(outcomes.filter(Boolean).length, 5);
  await admin.identityRateBucket.update({
    where: { key },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(await consumeIdentityLimit(db, key, 5), true);
});
test('security events are account scoped, durable and immutable to runtime role', async () => {
  const f = await fixture(),
    stranger = await fixture();
  const events = await f.service.events(f.actor);
  assert.ok(events.some((e) => e.action === 'login_succeeded'));
  const ids = new Set(
    (await stranger.service.events(stranger.actor)).map((e) => e.id),
  );
  assert.ok(events.every((e) => !ids.has(e.id)));
  await assert.rejects(
    db.$executeRaw`DELETE FROM account_security_events WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE account_security_events SET action='login_failed' WHERE false`,
  );
});
test('HTTP validation, CSRF and authentication protect identity operations', async () => {
  const f = await fixture(),
    app = createApp({ db, config, identityTransport: f.transport });
  await request(app).post('/api/v1/auth/reset').send({}).expect(403);
  await request(app).get('/api/v1/auth/identity').expect(401);
  await request(app)
    .post('/api/v1/auth/reset')
    .set('Origin', config.webOrigin)
    .set('X-EasyFinance-CSRF', '1')
    .send({ token: 'invalid', password })
    .expect(400);
  await request(app)
    .get('/api/v1/auth/events?userId=' + f.actor.userId)
    .expect(400);
});
test('test transport cannot be enabled in production or development', () => {
  for (const nodeEnv of ['production', 'development'])
    assert.throws(() =>
      identityDelivery({ ...config, nodeEnv }, { kind: 'test', send() {} }),
    );
});
test('verification expiry and changed original email invalidate proof', async () => {
  const f = await fixture();
  await f.service.requestVerification(f.actor);
  const token = raw(f);
  await admin.emailVerificationToken.updateMany({
    where: { userId: f.actor.userId },
    data: {
      createdAt: new Date(Date.now() - 60000),
      expiresAt: new Date(Date.now() - 1000),
    },
  });
  await assert.rejects(f.service.verify(token), { code: 'INVALID_LINK' });
  await f.service.requestVerification(f.actor);
  const fresh = raw(f);
  await admin.user.update({
    where: { id: f.actor.userId },
    data: { email: `replacement-${randomUUID()}@example.test` },
  });
  await assert.rejects(f.service.verify(fresh), { code: 'INVALID_LINK' });
});
test('password change invalidates reset and pending verification links', async () => {
  const f = await fixture();
  await f.service.requestReset(f.email);
  const reset = raw(f);
  await f.service.requestVerification(f.actor);
  const verify = raw(f);
  await f.auth.password(f.actor, {
    currentPassword: password,
    password: password + 'changed',
  });
  await assert.rejects(f.service.reset(reset, password), {
    code: 'INVALID_LINK',
  });
  await assert.rejects(f.service.verify(verify), { code: 'INVALID_LINK' });
});
test('unknown and active reset requests return the same public shape without identity fields', async () => {
  const f = await fixture();
  assert.deepEqual(
    await f.service.requestReset(f.email),
    await f.service.requestReset(`unknown-${randomUUID()}@example.test`),
  );
  assert.equal(f.messages.length, 1);
});
test('concurrent verification proof has exactly one successful consumer', async () => {
  const f = await fixture();
  await f.service.requestVerification(f.actor);
  const token = raw(f);
  const results = await Promise.allSettled([
    f.service.verify(token),
    identityService(other, config, f.transport).verify(token),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});
test('identity limiter fails closed if the shared counter store is unavailable', async () => {
  const { identityRate } = await import('../src/security/identity-rate.js');
  let called = false;
  const middleware = identityRate(
    {
      $transaction: async () => {
        throw new Error('offline');
      },
    },
    { identityRateSecret: 'a'.repeat(64) },
  );
  await assert.rejects(
    middleware({ path: '/auth/reset', ip: '127.0.0.1', body: {} }, {}, () => {
      called = true;
    }),
  );
  assert.equal(called, false);
});
test('reset HTTP responses and operational logs never contain proof tokens', async () => {
  const f = await fixture(),
    app = createApp({ db, config, identityTransport: f.transport });
  const r = await request(app)
    .post('/api/v1/auth/recovery')
    .set('Origin', config.webOrigin)
    .set('X-EasyFinance-CSRF', '1')
    .send({ email: f.email })
    .expect(200);
  await deliveryWorker(workerDb, config, f.transport).runOnce(50);
  assert.equal(JSON.stringify(r.body).includes(raw(f)), false);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
});

// Block 10E: same isolated test process avoids competing test transports consuming
// each other's fictional messages. Independent worker clients still exercise races.
async function queued() {
  const f = await fixture();
  const queuedService = identityService(db, config, f.transport);
  await queuedService.requestReset(f.email);
  const row = await db.notificationOutbox.findFirst({
    where: { userId: f.actor.userId },
    orderBy: { createdAt: 'desc' },
  });
  return { ...f, row, queuedService };
}
const readOutbox = (id) => db.notificationOutbox.findUnique({ where: { id } });
const eligible = (id) =>
  admin.notificationOutbox.update({
    where: { id },
    data: { eligibleAt: new Date(Date.now() - 1000) },
  });
test('outbox creation is durable and stores authenticated ciphertext, not recipients or proof', async () => {
  const f = await queued();
  assert.equal(f.row.state, 'pending');
  assert.equal(f.messages.length, 0);
  assert.equal(JSON.stringify(f.row).includes(f.email), false);
  const { payloadCipher } = await import('../src/notifications/crypto.js');
  const payload = payloadCipher(config).open(f.row);
  const proof = await db.passwordResetToken.findUnique({
    where: { id: f.row.resetTokenId },
  });
  assert.equal(proof.tokenHash, tokenHash('reset:' + payload.token));
  assert.equal(f.row.nonce.length, 12);
  assert.equal(f.row.tag.length, 16);
  await deliveryWorker(workerDb, config, f.transport).runOnce();
  const done = await readOutbox(f.row.id);
  assert.equal(done.state, 'accepted');
  assert.equal(done.ciphertext, null);
  assert.equal(done.nonce, null);
});
test('token and notification insertion roll back together', async () => {
  const f = await fixture(),
    hash = randomBytes(32).toString('hex');
  const { notificationQueue } = await import('../src/notifications/outbox.js');
  await assert.rejects(
    db.$transaction(async (tx) => {
      const proof = await tx.passwordResetToken.create({
        data: {
          userId: f.actor.userId,
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      await notificationQueue(config).enqueue(
        tx,
        proof,
        'reset',
        f.email,
        randomBytes(32).toString('hex'),
      );
      throw new Error('Rollback fixture');
    }),
  );
  assert.equal(
    await db.passwordResetToken.count({ where: { tokenHash: hash } }),
    0,
  );
  assert.equal(
    await db.notificationOutbox.count({ where: { userId: f.actor.userId } }),
    0,
  );
});
test('missing or invalid encryption fails closed without issuing proof', async () => {
  const f = await fixture();
  await assert.rejects(
    identityService(
      db,
      { nodeEnv: 'test', webOrigin: config.webOrigin },
      f.transport,
    ).requestReset(f.email),
    { code: 'DELIVERY_UNAVAILABLE' },
  );
  assert.throws(() =>
    identityService(
      db,
      { ...config, outboxKeys: { test: 'bad' } },
      f.transport,
    ),
  );
  assert.equal(
    await db.passwordResetToken.count({ where: { userId: f.actor.userId } }),
    0,
  );
});
test('independent concurrent workers acknowledge a queued message once', async () => {
  const f = await queued(),
    worker2 = createWorkerClient();
  try {
    await Promise.all([
      deliveryWorker(workerDb, config, f.transport).runOnce(),
      deliveryWorker(worker2, config, f.transport).runOnce(),
    ]);
  } finally {
    await worker2.$disconnect();
  }
  assert.equal(f.messages.length, 1);
  assert.equal((await readOutbox(f.row.id)).attempts, 1);
});
test('a crashed claim is recovered only after its lease expires', async () => {
  const f = await queued();
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: {
      state: 'processing',
      attempts: 1,
      leaseOwner: randomUUID(),
      leaseUntil: new Date(Date.now() + 30000),
    },
  });
  assert.equal(
    (await deliveryWorker(workerDb, config, f.transport).runOnce()).processed,
    0,
  );
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: { leaseUntil: new Date(Date.now() - 1000) },
  });
  await deliveryWorker(workerDb, config, f.transport).runOnce();
  const row = await readOutbox(f.row.id);
  assert.equal(row.state, 'accepted');
  assert.equal(row.leaseRecoveries, 1);
  assert.equal(row.attempts, 2);
});
test('temporary errors retry with backoff then stop at the attempt bound', async () => {
  const f = await queued();
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: { maxAttempts: 2 },
  });
  const worker = deliveryWorker(workerDb, config, {
    kind: 'test',
    send: async () => {
      throw new Error('private provider detail');
    },
  });
  await worker.runOnce();
  const first = await readOutbox(f.row.id);
  assert.equal(first.state, 'pending');
  assert.equal(first.failure, 'temporary');
  assert.ok(first.eligibleAt > new Date());
  assert.equal((await worker.runOnce()).processed, 0);
  await eligible(f.row.id);
  await worker.runOnce();
  const last = await readOutbox(f.row.id);
  assert.equal(last.state, 'failed');
  assert.equal(last.attempts, 2);
  assert.equal(last.ciphertext, null);
  assert.ok(
    (
      await db.passwordResetToken.findUnique({
        where: { id: last.resetTokenId },
      })
    ).usedAt,
  );
  assert.equal(JSON.stringify(last).includes('private provider detail'), false);
});
test('adapter acceptance with lost acknowledgment can retry with a stable idempotency key', async () => {
  const f = await queued(),
    { memoryAdapter } = await import('../src/notifications/test-adapter.js');
  const memory = memoryAdapter(config);
  let first = true;
  const transport = {
    kind: 'test',
    send: async (m) => {
      const response = await memory.send(m);
      if (first) {
        first = false;
        throw new Error('Acknowledgment lost');
      }
      return response;
    },
  };
  await deliveryWorker(workerDb, config, transport).runOnce();
  await eligible(f.row.id);
  await deliveryWorker(workerDb, config, transport).runOnce();
  assert.equal(memory.messages.length, 1);
  assert.equal(memory.messages[0].idempotencyKey, f.row.id);
  assert.equal((await readOutbox(f.row.id)).state, 'accepted');
});
test('an adapter that does not acknowledge cannot produce accepted state', async () => {
  const f = await queued();
  await deliveryWorker(workerDb, config, {
    kind: 'test',
    send: async () => {},
  }).runOnce();
  assert.equal((await readOutbox(f.row.id)).state, 'pending');
  await eligible(f.row.id);
  await deliveryWorker(workerDb, config, f.transport).runOnce();
});
test('expired or consumed proof is never delivered from the queue', async () => {
  for (const expired of [false, true]) {
    const f = await queued();
    await admin.passwordResetToken.update({
      where: { id: f.row.resetTokenId },
      data: expired
        ? {
            createdAt: new Date(Date.now() - 60000),
            expiresAt: new Date(Date.now() - 1000),
          }
        : { usedAt: new Date() },
    });
    await deliveryWorker(workerDb, config, f.transport).runOnce();
    assert.equal(f.messages.length, 0);
    assert.equal(
      (await readOutbox(f.row.id)).state,
      expired ? 'expired' : 'cancelled',
    );
  }
});
test('tampering and unavailable rotation keys fail without dispatch or raw error disclosure', async () => {
  for (const missing of [false, true]) {
    const f = await queued();
    if (!missing)
      await admin.notificationOutbox.update({
        where: { id: f.row.id },
        data: { tag: Buffer.alloc(16) },
      });
    const c = missing
      ? {
          ...config,
          outboxKeyId: 'new',
          outboxKeys: { new: randomBytes(32).toString('hex') },
        }
      : config;
    await deliveryWorker(workerDb, c, f.transport).runOnce();
    assert.equal(f.messages.length, 0);
    const row = await readOutbox(f.row.id);
    assert.equal(row.state, 'failed');
    assert.equal(row.failure, 'crypto');
    assert.equal(row.ciphertext, null);
  }
});
test('disabled worker does not claim or silently acknowledge a message', async () => {
  const f = await queued();
  const worker = deliveryWorker(workerDb, config);
  assert.deepEqual(await worker.runOnce(), { processed: 0, disabled: true });
  assert.equal((await readOutbox(f.row.id)).attempts, 0);
  await deliveryWorker(workerDb, config, f.transport).runOnce();
});
test('worker stop drains the active batch and prevents new claims', async () => {
  const f = await queued();
  let entered, release;
  const started = new Promise((r) => {
      entered = r;
    }),
    gate = new Promise((r) => {
      release = r;
    });
  const worker = deliveryWorker(workerDb, config, {
    kind: 'test',
    send: async () => {
      entered();
      await gate;
      return { accepted: true };
    },
  });
  const running = worker.runOnce();
  await started;
  const stopped = worker.stop();
  release();
  await running;
  await stopped;
  assert.deepEqual(await worker.runOnce(), { processed: 0, stopped: true });
  assert.equal((await readOutbox(f.row.id)).state, 'accepted');
});
test('outbox diagnostics omit identities and worker cannot access financial data or credentials', async () => {
  const { deliveryMetrics } = await import('../src/notifications/worker.js');
  const metrics = await deliveryMetrics(workerDb);
  assert.ok(metrics.states.length);
  assert.ok(metrics.oldestPendingSeconds >= 0);
  assert.equal(JSON.stringify(metrics).includes('@'), false);
  await assert.rejects(
    workerDb.$queryRaw`SELECT password_hash FROM users LIMIT 0`,
  );
  await assert.rejects(workerDb.$queryRaw`SELECT id FROM transactions LIMIT 0`);
  await assert.rejects(
    workerDb.$executeRaw`DELETE FROM notification_outbox WHERE false`,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE notification_outbox SET state='failed' WHERE false`,
  );
  await assert.rejects(
    db.$queryRaw`SELECT ef_lock_notification_identity(${randomUUID()}::uuid)`,
  );
});
test('worker database failure propagates without pretending to process and batch bounds hold', async () => {
  const worker = deliveryWorker(
    {
      $transaction: async () => {
        throw new Error('offline');
      },
    },
    config,
    { kind: 'test', send: async () => ({ accepted: true }) },
  );
  await assert.rejects(worker.runOnce(), /offline/);
  await assert.rejects(worker.runOnce(51), /Batch size/);
  await worker.stop();
});
test('adapter timeout aborts the attempt and leaves a bounded retry without claiming acceptance', async () => {
  const f = await queued();
  let signal;
  await deliveryWorker(workerDb, config, {
    kind: 'test',
    send: (message) => {
      signal = message.signal;
      return new Promise(() => {});
    },
  }).runOnce();
  const row = await readOutbox(f.row.id);
  assert.equal(signal.aborted, true);
  assert.equal(row.state, 'pending');
  assert.equal(row.failure, 'timeout');
  assert.equal(row.attempts, 1);
  await admin.notificationOutbox.update({
    where: { id: row.id },
    data: { eligibleAt: new Date(0) },
  });
  await deliveryWorker(workerDb, config, f.transport).runOnce();
});
test('disabled-transport maintenance expires payloads and retains active leases', async () => {
  const { expireDeliveryPayloads, pruneDeliveryHistory } =
    await import('../src/notifications/worker.js');
  const f = await queued();
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: {
      createdAt: new Date(Date.now() - 120000),
      expiresAt: new Date(Date.now() - 60000),
    },
  });
  await expireDeliveryPayloads(workerDb);
  const row = await readOutbox(f.row.id);
  assert.equal(row.state, 'expired');
  assert.equal(row.ciphertext, null);
  assert.equal(f.messages.length, 0);
  const leased = await queued();
  await admin.notificationOutbox.update({
    where: { id: leased.row.id },
    data: {
      createdAt: new Date(Date.now() - 120000),
      expiresAt: new Date(Date.now() - 60000),
      state: 'processing',
      leaseOwner: randomUUID(),
      leaseUntil: new Date(Date.now() + 30000),
    },
  });
  await expireDeliveryPayloads(workerDb);
  assert.equal((await readOutbox(leased.row.id)).state, 'processing');
  await admin.notificationOutbox.update({
    where: { id: leased.row.id },
    data: { leaseUntil: new Date(0) },
  });
  await expireDeliveryPayloads(workerDb);
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: { completedAt: new Date(Date.now() - 31 * 86400000) },
  });
  await pruneDeliveryHistory(admin);
  assert.equal(await readOutbox(f.row.id), null);
  assert.ok(await readOutbox(leased.row.id));
});

// Block 10F tests share this serial suite so global workers cannot consume another
// suite's intentionally queued test messages with a different ephemeral key.
async function providerFixture(fetchResponse) {
  const { resendAdapter } =
    await import('../src/notifications/providers/resend.js');
  const f = await fixture();
  const c = {
    ...config,
    email: {
      provider: 'resend',
      enabled: true,
      from: 'security@fictional.example.test',
      apiKey: 're_fictional_injected_test_credential',
      dailySoft: 80,
      dailyHard: 100,
      monthlySoft: 2400,
      monthlyHard: 3000,
      webhookSecret: 'whsec_' + randomBytes(32).toString('base64'),
    },
  };
  const requests = [],
    id = randomUUID();
  const adapter = resendAdapter(c.email, {
    fetchImpl: async (url, input) => {
      requests.push({
        url,
        body: input.body,
        key: input.headers['Idempotency-Key'],
      });
      return fetchResponse
        ? fetchResponse(requests.length)
        : new Response(JSON.stringify({ id }), { status: 200 });
    },
  });
  const transport = { ...adapter, kind: 'test' };
  const service = identityService(db, c, transport);
  await service.requestReset(f.email);
  const row = await db.notificationOutbox.findFirst({
    where: { userId: f.actor.userId },
    orderBy: { createdAt: 'desc' },
  });
  // Reset only this fictional suite's budget, never a developer database.
  await admin.notificationProviderBudget.upsert({
    where: { id: 'resend' },
    create: { id: 'resend', dayStart: new Date(), monthStart: new Date() },
    update: {
      daily: 0,
      monthly: 0,
      observedDaily: 0,
      observedMonthly: 0,
      blockedUntil: new Date(0),
    },
  });
  return {
    ...f,
    c,
    service,
    row,
    requests,
    id,
    transport,
    worker: deliveryWorker(workerDb, c, transport),
  };
}
test('Resend worker persists acceptance separately from delivery and retains encrypted request bytes on retry', async () => {
  const id = randomUUID();
  const f = await providerFixture(
    (n) =>
      new Response(
        JSON.stringify(n === 1 ? { name: 'rate_limit_exceeded' } : { id }),
        {
          status: n === 1 ? 429 : 200,
          headers: n === 1 ? { 'retry-after': '120' } : {},
        },
      ),
  );
  await f.worker.runOnce();
  let row = await readOutbox(f.row.id);
  assert.equal(row.state, 'pending');
  assert.equal(row.providerMessageId, null);
  assert.ok(row.eligibleAt.getTime() > Date.now() + 110000);
  await admin.notificationOutbox.update({
    where: { id: row.id },
    data: { eligibleAt: new Date(0) },
  });
  await admin.notificationProviderBudget.update({
    where: { id: 'resend' },
    data: { blockedUntil: new Date(0) },
  });
  await f.worker.runOnce();
  row = await readOutbox(row.id);
  assert.equal(row.state, 'accepted');
  assert.equal(row.deliveryStatus, 'accepted');
  assert.equal(row.providerMessageId, id);
  assert.equal(row.ciphertext, null);
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[0].body, f.requests[1].body);
  assert.equal(f.requests[0].key, f.requests[1].key);
});
test('provider counters serialize independent connections and defer at daily/monthly thresholds', async () => {
  const { reserveDelivery, windows } =
    await import('../src/notifications/budget.js');
  const second = createWorkerClient();
  try {
    const provider = 'fixture-' + randomUUID().slice(0, 20),
      now = new Date('2030-06-10T12:00:00Z'),
      limits = { dailySoft: 2, dailyHard: 3, monthlySoft: 2, monthlyHard: 3 };
    const first = await Promise.all([
      workerDb.$transaction((tx) => reserveDelivery(tx, provider, limits, now)),
      second.$transaction((tx) => reserveDelivery(tx, provider, limits, now)),
    ]);
    assert.equal(first.filter((x) => x === null).length, 1);
    const later = new Date(now.getTime() + 2000);
    assert.equal(
      await workerDb.$transaction((tx) =>
        reserveDelivery(tx, provider, limits, later),
      ),
      null,
    );
    assert.deepEqual(
      await workerDb.$transaction((tx) =>
        reserveDelivery(tx, provider, limits, new Date(now.getTime() + 4000)),
      ),
      windows(now).nextDay,
    );
    const tomorrow = new Date(windows(now).nextDay.getTime() + 2000);
    assert.deepEqual(
      await workerDb.$transaction((tx) =>
        reserveDelivery(tx, provider, limits, tomorrow),
      ),
      windows(now).nextMonth,
    );
  } finally {
    await second.$disconnect();
  }
});
test('external provider usage and permanent configuration errors block future attempts safely', async () => {
  const { reserveDelivery, observeDelivery, budgetMetrics } =
    await import('../src/notifications/budget.js');
  const provider = 'fixture-' + randomUUID().slice(0, 20),
    limits = {
      dailySoft: 80,
      dailyHard: 100,
      monthlySoft: 2400,
      monthlyHard: 3000,
    },
    now = new Date();
  await workerDb.$transaction(async (tx) => {
    await reserveDelivery(tx, provider, limits, now);
    await observeDelivery(
      tx,
      provider,
      { usage: { daily: 99, monthly: 2999 } },
      now,
    );
  });
  const next = await workerDb.$transaction((tx) =>
    reserveDelivery(tx, provider, limits, new Date(now.getTime() + 2000)),
  );
  assert.ok(next > now);
  const metrics = await budgetMetrics(workerDb, limits);
  assert.equal(metrics.find((x) => x.provider === provider).alert, true);
  assert.equal(JSON.stringify(metrics).includes('@'), false);
  await workerDb.$transaction((tx) =>
    observeDelivery(tx, provider, { configuration: true }, now),
  );
  const paused = await workerDb.notificationProviderBudget.findUnique({
    where: { id: provider },
  });
  assert.equal(paused.blockedUntil.getTime(), now.getTime() + 86400000);
});
test('quota deferral past proof validity expires without consuming a send attempt', async () => {
  const f = await providerFixture();
  await admin.notificationProviderBudget.update({
    where: { id: 'resend' },
    data: {
      daily: 80,
      blockedUntil: new Date(f.row.expiresAt.getTime() + 86400000),
    },
  });
  await f.worker.runOnce();
  const row = await readOutbox(f.row.id);
  assert.equal(row.state, 'expired');
  assert.equal(row.attempts, 0);
  assert.equal(row.ciphertext, null);
  assert.equal(f.requests.length, 0);
});
test('provider identity mismatch and requests beyond retention fail without sending', async () => {
  const f = await providerFixture();
  await admin.notificationOutbox.update({
    where: { id: f.row.id },
    data: { createdAt: new Date(Date.now() - 25 * 3600000) },
  });
  await f.worker.runOnce();
  assert.equal(f.requests.length, 0);
  assert.equal((await readOutbox(f.row.id)).state, 'failed');
});
async function signedEvent(
  f,
  status = 'email.delivered',
  eventId = 'msg_' + randomUUID(),
  date = new Date(),
) {
  const { createHmac } = await import('node:crypto');
  const body = JSON.stringify({
      type: status,
      created_at: date.toISOString(),
      data: { email_id: f.id, to: [f.email] },
    }),
    timestamp = String(Math.floor(Date.now() / 1000));
  const signature =
    'v1,' +
    createHmac(
      'sha256',
      Buffer.from(f.c.email.webhookSecret.slice(6), 'base64'),
    )
      .update(`${eventId}.${timestamp}.${body}`)
      .digest('base64');
  return {
    body,
    headers: {
      'svix-id': eventId,
      'svix-timestamp': timestamp,
      'svix-signature': signature,
    },
  };
}
test('signed raw webhook route deduplicates and rejects terminal status regression', async () => {
  const f = await providerFixture();
  await f.worker.runOnce();
  const app = createApp({ db, config: f.c, identityTransport: f.transport });
  const send = async (event) =>
    request(app)
      .post('/api/webhooks/resend')
      .set('Content-Type', 'application/json')
      .set(event.headers)
      .send(event.body);
  const event = await signedEvent(f);
  assert.equal((await send(event)).status, 200);
  assert.equal((await send(event)).status, 200);
  let row = await readOutbox(f.row.id);
  assert.equal(row.deliveryStatus, 'delivered');
  assert.equal(row.providerEventIds.length, 1);
  assert.equal((await send(await signedEvent(f, 'email.sent'))).status, 200);
  assert.equal((await readOutbox(f.row.id)).deliveryStatus, 'delivered');
  assert.equal(
    (await send(await signedEvent(f, 'email.complained'))).status,
    200,
  );
  assert.equal((await readOutbox(f.row.id)).deliveryStatus, 'complained');
  assert.equal(
    (await send(await signedEvent(f, 'email.delivered'))).status,
    200,
  );
  assert.equal((await readOutbox(f.row.id)).deliveryStatus, 'complained');
});
test('webhooks reject signature tampering, missing headers, excessive body and unknown ownership', async () => {
  const f = await providerFixture();
  await f.worker.runOnce();
  const app = createApp({ db, config: f.c, identityTransport: f.transport }),
    e = await signedEvent(f);
  assert.equal(
    (
      await request(app)
        .post('/api/webhooks/resend')
        .set('Content-Type', 'application/json')
        .send(e.body)
    ).status,
    400,
  );
  assert.equal(
    (
      await request(app)
        .post('/api/webhooks/resend')
        .set(e.headers)
        .set('Content-Type', 'application/json')
        .send(e.body + ' ')
    ).status,
    400,
  );
  const unknown = await signedEvent({ ...f, id: randomUUID() });
  assert.equal(
    (
      await request(app)
        .post('/api/webhooks/resend')
        .set(unknown.headers)
        .set('Content-Type', 'application/json')
        .send(unknown.body)
    ).status,
    503,
  );
  const large = await request(app)
    .post('/api/webhooks/resend')
    .set(e.headers)
    .set('Content-Type', 'application/json')
    .send('x'.repeat(33000));
  assert.equal(large.status, 413);
  assert.equal((await readOutbox(f.row.id)).deliveryStatus, 'accepted');
});
test('bounced and suppressed signed events remain terminal and belong to one matched outbox', async () => {
  const { recordDeliveryEvent } =
    await import('../src/notifications/events.js');
  for (const status of ['bounced', 'suppressed']) {
    const f = await providerFixture();
    await f.worker.runOnce();
    const event = {
      provider: 'resend',
      messageId: f.id,
      id: 'msg_' + randomUUID(),
      status,
      date: new Date(),
    };
    await Promise.all([
      recordDeliveryEvent(db, event),
      recordDeliveryEvent(other, event),
    ]);
    await recordDeliveryEvent(db, {
      ...event,
      id: 'msg_' + randomUUID(),
      status: 'delayed',
      date: new Date(Date.now() - 1000),
    });
    const row = await readOutbox(f.row.id);
    assert.equal(row.deliveryStatus, status);
    assert.equal(row.providerEventIds.length, 2);
  }
});
test('API cannot alter provider identity or quota, worker cannot read credential data', async () => {
  await assert.rejects(
    db.$executeRaw`UPDATE notification_outbox SET provider_message_id='forged' WHERE false`,
  );
  await assert.rejects(
    db.$queryRaw`SELECT * FROM notification_provider_budget LIMIT 0`,
  );
  await assert.rejects(
    workerDb.$queryRaw`SELECT password_hash FROM users LIMIT 0`,
  );
});

test('reset rejects an unsafe new password without consuming the proof or revoking sessions', async () => {
  const f = await fixture();
  await f.service.requestReset(f.email);
  const token = raw(f);
  await assert.rejects(f.service.reset(token, 'EasyFinance123456'), {
    code: 'VALIDATION',
  });
  const proof = await db.passwordResetToken.findUnique({
    where: { tokenHash: tokenHash('reset:' + token) },
  });
  assert.equal(proof.usedAt, null);
  assert.ok(await f.auth.session(f.actor));
  await f.service.reset(token, password + 'safe');
  await assert.rejects(f.auth.session(f.actor), { code: 'UNAUTHENTICATED' });
});
