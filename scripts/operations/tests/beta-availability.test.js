import test from 'node:test';
import assert from 'node:assert/strict';
import { betaAvailability, betaOrigin } from '../../beta/availability.js';
test('beta monitor checks only approved health/readiness with deadlines and no redirects', async () => {
  const paths = [];
  const result = await betaAvailability(async (url, options) => {
    assert.equal(url.origin, betaOrigin);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers, undefined);
    paths.push(url.pathname);
    return { ok: true };
  });
  assert.deepEqual(paths, ['/api/health', '/api/ready']);
  assert.equal(result.available, true);
});
test('beta monitor reports unavailable readiness without response content', async () => {
  const result = await betaAvailability(async (url) => ({
    ok: url.pathname === '/api/health',
  }));
  assert.deepEqual(result, { event: 'beta_availability', available: false });
});
test('beta monitor redacts transport failures', async () => {
  const result = await betaAvailability(async () => {
    throw new Error('private transport detail');
  });
  assert.equal(result.available, false);
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('custom domain monitor uses explicitly configured HTTPS origin', async () => {
  const hosts = [];
  const result = await betaAvailability(
    async (url) => {
      hosts.push(url.origin);
      return { ok: true };
    },
    { BETA_MONITOR_ORIGIN: 'https://beta.example.test' },
  );
  assert.equal(result.available, true);
  assert.deepEqual(hosts, [
    'https://beta.example.test',
    'https://beta.example.test',
  ]);
});
test('monitor rejects non-HTTPS and non-origin configuration before requests', async () => {
  for (const origin of [
    'http://beta.example.test',
    'https://127.0.0.1',
    'https://beta.example.test/path',
    'https://user:pass@beta.example.test',
  ])
    await assert.rejects(
      betaAvailability(() => assert.fail('no request'), {
        BETA_MONITOR_ORIGIN: origin,
      }),
    );
});
