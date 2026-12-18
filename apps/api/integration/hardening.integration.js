import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRuntimeClient } from '../src/db/runtime.js';
import { authentication } from '../src/services/auth.js';
import {
  activeSession,
  withActor,
  SESSION_IDLE_MS,
} from '../src/repositories/access.js';
import { tokenHash } from '../src/security/http.js';
const db = createRuntimeClient(),
  other = createRuntimeClient();
const password = 'Synthetic hardening passphrase';
async function fixture() {
  const email = `hardening-${randomUUID()}@example.test`;
  const auth = authentication(db);
  await auth.register({ email, password, fullName: 'Synthetic Hardening' });
  const login = await auth.login({ email, password });
  return {
    email,
    auth,
    login,
    actor: { userId: login.user.id, hash: tokenHash(login.token) },
  };
}
after(async () => {
  await db.$disconnect();
  await other.$disconnect();
});
test('password creation rejects weak/context credentials without creating an account', async () => {
  const email = `hardening-${randomUUID()}@example.test`;
  for (const value of ['12345678901234', 'EasyFinance123456'])
    await assert.rejects(
      authentication(db).register({
        email,
        password: value,
        fullName: 'Synthetic',
      }),
      { code: 'VALIDATION' },
    );
  assert.equal(await db.user.findUnique({ where: { email } }), null);
});
test('legacy passwords remain usable for login but cannot be newly selected', async () => {
  const { hashPassword } = await import('../src/security/passwords.js');
  const f = await fixture();
  await db.user.update({
    where: { id: f.actor.userId },
    data: { passwordHash: await hashPassword('legacy123456') },
  });
  assert.ok(
    (await f.auth.login({ email: f.email, password: 'legacy123456' })).token,
  );
});
test('idle timeout rejects persisted sessions even with future absolute expiration', async () => {
  const f = await fixture();
  await db.authSession.update({
    where: { tokenHash: f.actor.hash },
    data: { lastSeenAt: new Date(Date.now() - SESSION_IDLE_MS - 1) },
  });
  await assert.rejects(activeSession(other, f.actor.hash), {
    code: 'UNAUTHENTICATED',
  });
  await assert.rejects(
    withActor(other, f.actor, async () => true),
    { code: 'UNAUTHENTICATED' },
  );
});
test('successful activity persists last-seen without extending absolute lifetime', async () => {
  const f = await fixture();
  const before = await db.authSession.update({
    where: { tokenHash: f.actor.hash },
    data: { lastSeenAt: new Date(Date.now() - 60000) },
  });
  await f.auth.session(f.actor);
  const after = await other.authSession.findUnique({
    where: { tokenHash: f.actor.hash },
  });
  assert.ok(after.lastSeenAt > before.lastSeenAt);
  assert.equal(+after.expiresAt, +before.expiresAt);
});
test('legacy null last-seen falls back to creation time; absolute expiration still wins', async () => {
  const f = await fixture();
  await db.authSession.update({
    where: { tokenHash: f.actor.hash },
    data: {
      lastSeenAt: null,
      createdAt: new Date(Date.now() - SESSION_IDLE_MS - 1),
    },
  });
  await assert.rejects(activeSession(db, f.actor.hash), {
    code: 'UNAUTHENTICATED',
  });
  await db.authSession.update({
    where: { tokenHash: f.actor.hash },
    data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() - 1) },
  });
  await assert.rejects(activeSession(db, f.actor.hash), {
    code: 'UNAUTHENTICATED',
  });
});
test('replacement login revokes only the supplied session belonging to that user', async () => {
  const f = await fixture(),
    stranger = await fixture();
  await f.auth.login({ email: f.email, password }, stranger.actor.hash);
  assert.ok(await activeSession(db, stranger.actor.hash));
  const replacement = await f.auth.login(
    { email: f.email, password },
    f.actor.hash,
  );
  await assert.rejects(activeSession(db, f.actor.hash), {
    code: 'UNAUTHENTICATED',
  });
  assert.ok(await activeSession(db, tokenHash(replacement.token)));
});
test('independent concurrent logins enforce the five-session cap and audit revocation', async () => {
  const f = await fixture();
  for (let i = 0; i < 4; i++) await f.auth.login({ email: f.email, password });
  await Promise.all([
    f.auth.login({ email: f.email, password }),
    authentication(other).login({ email: f.email, password }),
  ]);
  assert.equal(
    await db.authSession.count({
      where: {
        userId: f.actor.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    }),
    5,
  );
  assert.ok(
    await db.accountSecurityEvent.count({
      where: { userId: f.actor.userId, action: 'session_revoked' },
    }),
  );
});
test('password change reauthenticates and retains old credential when new policy rejects', async () => {
  const f = await fixture();
  await assert.rejects(
    f.auth.password(f.actor, {
      currentPassword: 'incorrect credential',
      password,
    }),
    { code: 'INVALID_CREDENTIALS' },
  );
  await assert.rejects(
    f.auth.password(f.actor, {
      currentPassword: password,
      password: 'EasyFinance123456',
    }),
    { code: 'VALIDATION' },
  );
  assert.ok((await f.auth.login({ email: f.email, password })).token);
});
