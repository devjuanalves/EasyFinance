import 'dotenv/config';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { createRuntimeClient } from '../src/db/runtime.js';
import { authentication } from '../src/services/auth.js';
import { activeSession, withActor } from '../src/repositories/access.js';
import { tokenHash } from '../src/security/http.js';
const db = createRuntimeClient(),
  other = createRuntimeClient();
const password = 'Fictional closed beta passphrase';
const entries = Array.from({ length: 2 }, () => {
  const code = randomBytes(32).toString('hex');
  return {
    code,
    userId: randomUUID(),
    email: `beta-${randomUUID()}@example.test`,
    tokenHash: createHash('sha256')
      .update('beta:' + code)
      .digest('hex'),
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
});
const registry = () =>
  JSON.stringify(entries.map(({ code: _code, ...e }) => e));
process.env.BETA_CONTACTS_VERIFIED = 'yes';
process.env.BETA_SUPPORT_EMAIL = 'support@example.test';
process.env.BETA_PRIVACY_EMAIL = 'privacy@example.test';
process.env.BETA_MODE = 'closed';
process.env.MFA_ENFORCEMENT = 'all';
process.env.BETA_INVITATIONS_JSON = registry();
after(async () => {
  await db.$disconnect();
  await other.$disconnect();
});
const input = (e) => ({
  fullName: 'Fictional Beta Tester',
  email: e.email,
  password,
  invitationCode: e.code,
});
test('closed beta denies missing, wrong-email and expired invitations before writes', async () => {
  const auth = authentication(db);
  await assert.rejects(
    auth.register({ ...input(entries[0]), invitationCode: undefined }),
    { code: 'INVITATION_REQUIRED' },
  );
  await assert.rejects(
    auth.register({ ...input(entries[0]), email: 'uninvited@example.test' }),
    { code: 'INVITATION_REQUIRED' },
  );
  process.env.BETA_INVITATIONS_JSON = JSON.stringify([
    { ...JSON.parse(registry())[0], expiresAt: '2020-01-01T00:00:00Z' },
  ]);
  try {
    await assert.rejects(auth.register(input(entries[0])), {
      code: 'INVITATION_REQUIRED',
    });
  } finally {
    process.env.BETA_INVITATIONS_JSON = registry();
  }
  assert.equal(
    await db.user.count({
      where: { id: { in: entries.map((e) => e.userId) } },
    }),
    0,
  );
});
test('independent registrations atomically consume one fixed account identity without replacing its password', async () => {
  const a = authentication(db),
    b = authentication(other);
  await Promise.all([
    a.register(input(entries[0])),
    b.register(input(entries[0])),
  ]);
  assert.equal(await db.user.count({ where: { id: entries[0].userId } }), 1);
  await a.register({
    ...input(entries[0]),
    password: 'Different fictional beta passphrase',
  });
  const session = await a.login(input(entries[0]));
  assert.equal(session.user.id, entries[0].userId);
  assert.equal(session.user.enrollmentRequired, true);
  await assert.rejects(
    withActor(
      db,
      { userId: session.user.id, hash: tokenHash(session.token) },
      async () => 'financial data',
    ),
    { code: 'MFA_ENROLLMENT_REQUIRED' },
  );
});
test('removing a cohort account denies existing sessions and fresh login while retaining data', async () => {
  const auth = authentication(db);
  await auth.register(input(entries[1]));
  const session = await auth.login(input(entries[1]));
  process.env.BETA_INVITATIONS_JSON = JSON.stringify([
    JSON.parse(registry())[0],
  ]);
  try {
    await assert.rejects(activeSession(db, tokenHash(session.token)), {
      code: 'UNAUTHENTICATED',
    });
    await assert.rejects(auth.login(input(entries[1])), {
      code: 'INVALID_CREDENTIALS',
    });
    assert.equal(await db.user.count({ where: { id: entries[1].userId } }), 1);
  } finally {
    process.env.BETA_INVITATIONS_JSON = registry();
  }
});
