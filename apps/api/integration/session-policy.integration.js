import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import request from 'supertest';
import { createRuntimeClient } from '../src/db/runtime.js';
import { authentication } from '../src/services/auth.js';
import { sessionManagement } from '../src/services/session-management.js';
import { mfaService } from '../src/services/mfa.js';
import { activeSession, withActor } from '../src/repositories/access.js';
import { tokenHash } from '../src/security/http.js';
import { totp } from '../src/security/mfa.js';
import { createApp } from '../src/app.js';
const db = createRuntimeClient(),
  other = createRuntimeClient();
const password = 'Fictional session policy passphrase';
const keys = {
  MFA_KEY_ID: 'test',
  MFA_KEYS_JSON: JSON.stringify({ test: randomBytes(32).toString('hex') }),
};
const sessions = sessionManagement(db, keys),
  mfa = mfaService(db, keys);
after(async () => {
  await db.$disconnect();
  await other.$disconnect();
});
async function fixture() {
  const email = `policy-${randomUUID()}@example.test`,
    auth = authentication(db);
  await auth.register({ email, password, fullName: 'Fictional Policy' });
  const login = await auth.login({ email, password });
  return {
    email,
    auth,
    login,
    actor: { userId: login.user.id, hash: tokenHash(login.token) },
  };
}
async function policy(mode, ids, fn) {
  const old = [process.env.MFA_ENFORCEMENT, process.env.MFA_REQUIRED_USER_IDS];
  process.env.MFA_ENFORCEMENT = mode;
  process.env.MFA_REQUIRED_USER_IDS = ids;
  try {
    await fn();
  } finally {
    for (const [i, key] of [
      'MFA_ENFORCEMENT',
      'MFA_REQUIRED_USER_IDS',
    ].entries())
      old[i] === undefined
        ? delete process.env[key]
        : (process.env[key] = old[i]);
  }
}
test('session inventory exposes only own public metadata and current marker', async () => {
  const a = await fixture(),
    b = await fixture();
  await a.auth.login({ email: a.email, password });
  const rows = await sessions.list(a.actor);
  assert.equal(rows.length, 2);
  assert.equal(rows.filter((s) => s.current).length, 1);
  for (const row of rows)
    assert.deepEqual(
      Object.keys(row).sort(),
      ['createdAt', 'current', 'expiresAt', 'id', 'lastSeenAt'].sort(),
    );
  assert.ok(!JSON.stringify(rows).includes(a.actor.hash));
  assert.ok(
    !(await sessions.list(b.actor)).some((r) =>
      rows.some((s) => s.id === r.id),
    ),
  );
});
test('selected revocation requires fresh password, owner scope and emits audit', async () => {
  const a = await fixture(),
    b = await fixture();
  const foreign = (await sessions.list(b.actor))[0].id;
  await assert.rejects(
    sessions.revoke(a.actor, {
      scope: 'selected',
      sessionId: foreign,
      currentPassword: password,
    }),
    { code: 'NOT_FOUND' },
  );
  const second = await a.auth.login({ email: a.email, password }),
    target = (await sessions.list(a.actor)).find((s) => !s.current).id;
  await assert.rejects(
    sessions.revoke(a.actor, {
      scope: 'selected',
      sessionId: target,
      currentPassword: 'wrong',
    }),
    { code: 'INVALID_CREDENTIALS' },
  );
  assert.equal(
    (
      await sessions.revoke(a.actor, {
        scope: 'selected',
        sessionId: target,
        currentPassword: password,
      })
    ).revoked,
    1,
  );
  await assert.rejects(activeSession(other, tokenHash(second.token)));
  assert.ok(await activeSession(db, a.actor.hash));
  assert.ok(
    await db.accountSecurityEvent.count({
      where: { userId: a.actor.userId, action: 'session_revoked' },
    }),
  );
});
test('all-other revocation preserves caller; all revocation rejects caller afterward', async () => {
  const a = await fixture();
  await a.auth.login({ email: a.email, password });
  assert.equal(
    (
      await sessions.revoke(a.actor, {
        scope: 'others',
        currentPassword: password,
      })
    ).signInAgain,
    false,
  );
  assert.equal((await sessions.list(a.actor)).length, 1);
  assert.equal(
    (
      await sessions.revoke(a.actor, {
        scope: 'all',
        currentPassword: password,
      })
    ).signInAgain,
    true,
  );
  await assert.rejects(sessions.list(a.actor), { code: 'UNAUTHENTICATED' });
});
test('independent concurrent selected revocations are serialized and stale sessions cannot mutate', async () => {
  const a = await fixture();
  await a.auth.login({ email: a.email, password });
  const target = (await sessions.list(a.actor)).find((s) => !s.current).id;
  const input = {
    scope: 'selected',
    sessionId: target,
    currentPassword: password,
  };
  const result = await Promise.all([
    sessions.revoke(a.actor, input),
    sessionManagement(other, keys).revoke(a.actor, input),
  ]);
  assert.equal(
    result.reduce((n, r) => n + r.revoked, 0),
    1,
  );
  await db.authSession.update({
    where: { tokenHash: a.actor.hash },
    data: { lastSeenAt: new Date(0) },
  });
  await assert.rejects(
    sessions.revoke(a.actor, { scope: 'all', currentPassword: password }),
    { code: 'UNAUTHENTICATED' },
  );
});
test('MFA session management requires fresh factor proof and cancels pending challenges', async () => {
  const a = await fixture(),
    enroll = await mfa.begin(a.actor, { currentPassword: password });
  const codes = (
    await mfa.activate(a.actor, {
      currentPassword: password,
      code: totp(enroll.manualKey).generate(),
    })
  ).recoveryCodes;
  const login = await mfa.complete(
    (await a.auth.login({ email: a.email, password })).challenge,
    codes[0],
  );
  const actor = { userId: a.actor.userId, hash: tokenHash(login.token) };
  const pending = await a.auth.login({ email: a.email, password });
  await assert.rejects(
    sessions.revoke(actor, { scope: 'others', currentPassword: password }),
    { code: 'INVALID_MFA' },
  );
  await sessions.revoke(actor, {
    scope: 'others',
    currentPassword: password,
    code: codes[1],
  });
  await assert.rejects(mfa.complete(pending.challenge, codes[2]), {
    code: 'INVALID_MFA',
  });
  await assert.rejects(
    sessions.revoke(actor, {
      scope: 'all',
      currentPassword: password,
      code: codes[1],
    }),
    { code: 'INVALID_MFA' },
  );
});
test('cohort policy restricts one immutable identity while preserving enrollment and other users', async () => {
  const a = await fixture(),
    b = await fixture();
  await policy('cohort', a.actor.userId, async () => {
    assert.equal((await a.auth.session(a.actor)).enrollmentRequired, true);
    await assert.rejects(
      withActor(db, a.actor, async () => true),
      { code: 'MFA_ENROLLMENT_REQUIRED' },
    );
    assert.equal(await withActor(db, b.actor, async () => true), true);
    assert.equal((await mfa.status(a.actor)).enabled, false);
    assert.equal((await sessions.list(a.actor)).length, 1);
    const e = await mfa.begin(a.actor, { currentPassword: password });
    const codes = (
      await mfa.activate(a.actor, {
        currentPassword: password,
        code: totp(e.manualKey).generate(),
      })
    ).recoveryCodes;
    const l = await mfa.complete(
      (await a.auth.login({ email: a.email, password })).challenge,
      codes[0],
    );
    const actor = { userId: a.actor.userId, hash: tokenHash(l.token) };
    assert.equal(await withActor(other, actor, async () => true), true);
    await assert.rejects(
      mfa.disable(actor, { currentPassword: password, code: codes[1] }),
      { code: 'MFA_REQUIRED' },
    );
  });
});
test('all-user enforcement covers existing sessions and newly registered accounts; off restores optional policy', async () => {
  const a = await fixture();
  await policy('all', '', async () => {
    const b = await fixture();
    assert.equal(b.login.user.enrollmentRequired, true);
    for (const actor of [a.actor, b.actor])
      await assert.rejects(
        withActor(db, actor, async () => true),
        { code: 'MFA_ENROLLMENT_REQUIRED' },
      );
  });
  assert.equal(await withActor(db, a.actor, async () => true), true);
});
test('HTTP session management enforces authentication, CSRF and strict writable fields', async () => {
  const a = await fixture(),
    origin = 'http://localhost:5173',
    app = createApp({ db, config: { webOrigin: origin, nodeEnv: 'test' } });
  await request(app).get('/api/v1/auth/sessions').expect(401);
  await request(app)
    .post('/api/v1/auth/sessions/revoke')
    .set('Cookie', `ef_session=${a.login.token}`)
    .send({ scope: 'all', currentPassword: password })
    .expect(403);
  await request(app)
    .post('/api/v1/auth/sessions/revoke')
    .set('Cookie', `ef_session=${a.login.token}`)
    .set('Origin', origin)
    .set('X-EasyFinance-CSRF', '1')
    .send({ scope: 'all', currentPassword: password, userId: a.actor.userId })
    .expect(400);
  await policy('all', '', async () => {
    await request(app)
      .get('/api/v1/workspaces')
      .set('Cookie', `ef_session=${a.login.token}`)
      .expect(403);
    await request(app)
      .get('/api/v1/auth/identity')
      .set('Cookie', `ef_session=${a.login.token}`)
      .expect(200);
  });
});
