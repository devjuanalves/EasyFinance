// Fictional HTTPS smoke test; never opens a public listener or external provider.
/* global document, innerWidth */
import { createServer } from 'node:https';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { createApp } from '../../apps/api/src/app.js';
import { parseEnv } from '../../apps/api/src/config/env.js';
import { createRuntimeClient } from '../../apps/api/src/db/runtime.js';
import { authentication } from '../../apps/api/src/services/auth.js';
import { disposableDatabaseUrl } from '../../database/scripts/safety.js';
disposableDatabaseUrl();
mkdirSync('.tmp/10g-https', { recursive: true, mode: 0o700 });
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    '.tmp/10g-https/key.pem',
    '-out',
    '.tmp/10g-https/cert.pem',
    '-days',
    '1',
    '-subj',
    '/CN=app.example.test',
  ],
  { stdio: 'ignore' },
);
const db = createRuntimeClient(),
  origin = 'https://app.example.test:13443';
const config = parseEnv({
  NODE_ENV: 'production',
  APP_ENV: 'staging',
  API_MODE: 'api',
  SERVE_WEB: 'true',
  WEB_ORIGIN: origin,
  PUBLIC_API_ORIGIN: origin,
  IDENTITY_RATE_SECRET: randomBytes(32).toString('hex'),
  OUTBOX_KEY_ID: 'test',
  OUTBOX_KEYS_JSON: JSON.stringify({ test: randomBytes(32).toString('hex') }),
});
const server = createServer(
  {
    key: readFileSync('.tmp/10g-https/key.pem'),
    cert: readFileSync('.tmp/10g-https/cert.pem'),
  },
  createApp({ db, config }),
);
let browser;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(13443, '127.0.0.1', resolve);
  });
  browser = await chromium.launch({
    args: [
      '--host-resolver-rules=MAP app.example.test 127.0.0.1',
      '--no-proxy-server',
    ],
  });
  for (const [label, width, height] of [
    ['desktop', 1440, 900],
    ['mobile', 390, 844],
  ]) {
    const email = `hosting-${randomUUID()}@example.test`,
      password = 'Fictional-Hosting-Browser-Password!';
    await authentication(db).register({
      email,
      password,
      fullName: 'Fictional Hosting',
    });
    const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        viewport: { width, height },
      }),
      page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (
        m.type() === 'error' &&
        !(
          m.location().url.includes('/auth/session') && m.text().includes('401')
        )
      )
        errors.push(m.text());
    });
    const response = await page.goto(origin + '/login');
    assert.match(
      response.headers()['content-security-policy'],
      /frame-ancestors 'none'/,
    );
    assert.match(response.headers()['strict-transport-security'], /31536000/);
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/\/(home|onboarding)/);
    const cookies = await context.cookies(origin + '/api/v1/auth/session');
    const session = cookies.find((c) => c.name === 'ef_session');
    assert.ok(
      session?.secure && session.httpOnly && session.sameSite === 'Strict',
    );
    await page.reload();
    const result = await page.evaluate(async () => {
      const me = await fetch('/api/v1/auth/session');
      const csrf = await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      return {
        me: me.status,
        csrf: csrf.status,
        width: document.documentElement.scrollWidth,
        viewport: innerWidth,
        storage: localStorage.length + sessionStorage.length,
      };
    });
    assert.equal(result.me, 200);
    assert.equal(result.csrf, 403);
    assert.ok(result.width <= result.viewport);
    assert.equal(result.storage, 0);
    // The deliberate rejected CSRF request can produce one browser resource error.
    assert.ok(errors.every((e) => e.includes('403')));
    const foreign = await context.request.post(
      'https://127.0.0.1:13443/api/v1/auth/logout',
      {
        headers: {
          Origin: 'https://evil.example.test',
          Cookie: `ef_session=${session.value}`,
          'X-EasyFinance-CSRF': '1',
        },
        data: {},
      },
    );
    assert.equal(foreign.status(), 403);
    assert.notEqual(
      foreign.headers()['access-control-allow-origin'],
      'https://evil.example.test',
    );
    mkdirSync('test-results/block10g-layouts', { recursive: true });
    await page.screenshot({
      path: `test-results/block10g-layouts/${label}-https.png`,
      fullPage: true,
    });
    const logout = await page.evaluate(
      async () =>
        (
          await fetch('/api/v1/auth/logout', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-EasyFinance-CSRF': '1',
            },
            body: '{}',
          })
        ).status,
    );
    assert.equal(logout, 200);
    assert.equal(
      await page.evaluate(
        async () => (await fetch('/api/v1/auth/session')).status,
      ),
      401,
    );
    await context.close();
    console.log(
      `${label}: HTTPS production build, Secure/HttpOnly/Strict session, refresh, CSP, CORS/CSRF and logout passed`,
    );
  }
} catch (error) {
  // Browser errors can include cookies and request headers: never serialize them.
  console.error(
    JSON.stringify({ event: 'hosting_browser_failed', kind: error.name }),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await db.$disconnect();
}
