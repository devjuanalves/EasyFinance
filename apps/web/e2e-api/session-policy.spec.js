import { test, expect } from '../e2e-support/api-test.js';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createRuntimeClient } from '../../api/src/db/runtime.js';
import { authentication } from '../../api/src/services/auth.js';
import { hashPassword } from '../../api/src/security/passwords.js';
import { totp } from '../../api/src/security/mfa.js';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const password = 'Fictional session browser passphrase';
async function login(page, email) {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
test('own session inventory, selected/other revocation and revoke-all work in browser', async ({
  page,
}, info) => {
  const db = createRuntimeClient(),
    email = `sessions-${randomUUID()}@example.test`;
  try {
    const auth = authentication(db);
    await auth.register({ email, password, fullName: 'Session Browser' });
    await auth.login({ email, password });
    await login(page, email);
    await expect(page).toHaveURL(/\/onboarding$/);
    await page.goto('/account-security');
    await expect(
      page.getByRole('heading', { name: 'Your active sessions' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Revoke other session', exact: true }),
    ).toHaveCount(1);
    await page
      .getByRole('button', { name: 'Revoke all other sessions', exact: true })
      .click();
    await page
      .getByLabel('Password to revoke sessions', { exact: true })
      .fill(password);
    await page
      .getByRole('button', { name: 'Confirm revocation', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Revoke other session', exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('This session', { exact: true })).toBeVisible();
    await mkdir('test-results/block11a3-layouts', { recursive: true });
    await page.screenshot({
      path: `test-results/block11a3-layouts/${info.project.name}-sessions.png`,
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole('button', { name: 'Revoke every session', exact: true })
      .click();
    await page
      .getByLabel('Password to revoke sessions', { exact: true })
      .fill(password);
    await page
      .getByRole('button', { name: 'Confirm revocation', exact: true })
      .click();
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    await db.$disconnect();
  }
});
test('mandated cohort reaches enrollment before financial access and gains access after factor verification', async ({
  page,
}, info) => {
  const db = createRuntimeClient(),
    id = process.env.MFA_REQUIRED_USER_IDS,
    email = `mandated-${randomUUID()}@example.test`;
  try {
    await db.user.create({
      data: {
        id,
        email,
        fullName: 'Mandated Browser',
        passwordHash: await hashPassword(password),
      },
    });
    await login(page, email);
    await expect(page).toHaveURL(/\/account-security$/);
    await expect(
      page.getByText('Your account requires MFA enrollment', { exact: false }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        async () => (await fetch('/api/v1/workspaces')).status,
      ),
    ).toBe(403);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/account-security$/);
    await page
      .getByLabel('Password for authenticator changes', { exact: true })
      .fill(password);
    await page
      .getByRole('button', { name: 'Set up authenticator', exact: true })
      .click();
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
    await page
      .getByRole('button', { name: 'Activate authenticator', exact: true })
      .click();
    await expect(
      page.getByRole('list', { name: 'New recovery codes' }),
    ).toBeVisible();
    const codes = await page
      .locator('[aria-label="New recovery codes"] code')
      .allTextContents();
    await page.getByLabel('I have saved my recovery codes securely').check();
    await page
      .getByRole('button', { name: 'Continue to sign in', exact: true })
      .click();
    await login(page, email);
    await page
      .getByLabel('Authenticator or recovery code', { exact: true })
      .fill(codes[0]);
    await page
      .getByRole('button', { name: 'Verify sign-in', exact: true })
      .click();
    await expect(page).toHaveURL(/\/onboarding$/);
    expect(
      await page.evaluate(
        async () => (await fetch('/api/v1/workspaces')).status,
      ),
    ).toBe(200);
    await page.goto('/account-security');
    await expect(
      page.getByText('MFA:').filter({ hasText: 'Enabled' }),
    ).toBeVisible();
    await mkdir('test-results/block11a3-layouts', { recursive: true });
    await page.screenshot({
      path: `test-results/block11a3-layouts/${info.project.name}-mandated.png`,
      fullPage: true,
    });
  } finally {
    await db.$disconnect();
  }
});
