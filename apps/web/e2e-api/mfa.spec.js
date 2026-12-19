import { test, expect } from '../e2e-support/api-test.js';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createRuntimeClient } from '../../api/src/db/runtime.js';
import { authentication } from '../../api/src/services/auth.js';
import { workspaces } from '../../api/src/services/workspaces.js';
import { tokenHash } from '../../api/src/security/http.js';
import { totp } from '../../api/src/security/mfa.js';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test('authenticator enrollment, recovery login, rotation and removal persist safely', async ({
  page,
}, info) => {
  const db = createRuntimeClient(),
    email = `browser-mfa-${randomUUID()}@example.test`,
    password = 'Fictional MFA browser passphrase';
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  async function login(code) {
    await page.goto('/login');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    if (code) {
      await page
        .getByLabel('Authenticator or recovery code', { exact: true })
        .fill(code);
      await page
        .getByRole('button', { name: 'Verify sign-in', exact: true })
        .click();
    }
    await expect(page).toHaveURL('http://localhost:5173/');
    await page.goto('/account-security');
  }
  async function enroll(replacing = false, recovery) {
    await page
      .getByLabel('Password for authenticator changes', { exact: true })
      .fill(password);
    if (replacing)
      await page
        .getByLabel('Current authenticator or recovery code')
        .fill(recovery);
    await page
      .getByRole('button', {
        name: replacing ? 'Replace authenticator' : 'Set up authenticator',
        exact: true,
      })
      .click();
    const qr = page.getByAltText('Authenticator enrollment QR code');
    await expect(qr).toBeVisible();
    const key = await page
      .locator('p')
      .filter({ hasText: 'Manual key:' })
      .locator('code')
      .textContent();
    await page
      .getByLabel('Password for authenticator changes', { exact: true })
      .fill(password);
    await page
      .getByLabel('New authenticator code', { exact: true })
      .fill(totp(key).generate());
    await mkdir('test-results/block11a2-layouts', { recursive: true });
    await page.screenshot({
      path: `test-results/block11a2-layouts/${info.project.name}-enrollment.png`,
      fullPage: true,
      mask: [
        qr,
        page.locator('p').filter({ hasText: 'Manual key:' }),
        page.getByLabel('New authenticator code', { exact: true }),
      ],
    });
    await page
      .getByRole('button', { name: 'Activate authenticator', exact: true })
      .click();
    return getCodes();
  }
  async function getCodes() {
    const list = page.getByRole('list', { name: 'New recovery codes' });
    await expect(list).toBeVisible();
    const codes = await list.locator('code').allTextContents();
    expect(codes).toHaveLength(10);
    await expect(
      page.getByRole('button', { name: 'Continue to sign in' }),
    ).toBeDisabled();
    await page.screenshot({
      path: `test-results/block11a2-layouts/${info.project.name}-recovery.png`,
      fullPage: true,
      mask: [list],
    });
    await page.getByLabel('I have saved my recovery codes securely').check();
    await page.getByRole('button', { name: 'Continue to sign in' }).click();
    return codes;
  }
  try {
    const auth = authentication(db);
    await auth.register({ email, password, fullName: 'Fictional MFA Browser' });
    const l = await auth.login({ email, password });
    await workspaces(db).onboard(
      { userId: l.user.id, hash: tokenHash(l.token) },
      {
        workspaceName: 'MFA synthetic',
        currency: 'AUD',
        timeZone: 'UTC',
        workspaceType: 'personal',
      },
    );
    await login();
    let codes = await enroll();
    await login(codes[0]);
    await expect(page.getByText('MFA:', { exact: false })).toContainText(
      'Enabled',
    );
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Replace authenticator', exact: true }),
    ).toBeVisible();
    codes = await enroll(true, codes[1]);
    await login(codes[0]);
    await page
      .getByLabel('Password for authenticator changes', { exact: true })
      .fill(password);
    await page
      .getByLabel('Current authenticator or recovery code')
      .fill(codes[1]);
    page.once('dialog', (d) => d.accept());
    await page
      .getByRole('button', { name: 'Regenerate recovery codes' })
      .click();
    codes = await getCodes();
    await login(codes[0]);
    await page
      .getByLabel('Password for authenticator changes', { exact: true })
      .fill(password);
    await page
      .getByLabel('Current authenticator or recovery code')
      .fill(codes[1]);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Remove authenticator' }).click();
    await page.getByRole('button', { name: 'Continue to sign in' }).click();
    await login();
    await expect(page.getByText('MFA:', { exact: false })).toContainText(
      'Not enabled',
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await db.$disconnect();
  }
});
