import { test, expect } from '../e2e-support/api-test.js';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import pg from 'pg';
import { assessmentTarget } from '../../../scripts/security/target.js';
import { authDiagnostics } from '../e2e-support/auth-diagnostics.js';

test.use({ timezoneId: 'Australia/Sydney' });
const diagnostics = new WeakMap();
test.beforeEach(async ({ page }) => {
  diagnostics.set(page, authDiagnostics(page));
});
test.afterEach(async ({ page }) => {
  const snapshot = diagnostics.get(page);
  if (snapshot) {
    try {
      console.log(JSON.stringify(await snapshot()));
    } catch {
      console.log(
        JSON.stringify({ event: 'acceptance_auth_diagnostics_unavailable' }),
      );
    }
  }
});

test('acceptance: exact dated cash survives logout/login and matches PostgreSQL', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  assessmentTarget();
  const email = `acceptance-${randomUUID()}@example.test`;
  const password = 'Fictional-acceptance-only!';
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(String(response.status()));
  });
  await page.goto('/signup');
  await page.getByLabel('Full name', { exact: true }).fill('Acceptance Tester');
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('checkbox').check();
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  const login = async () => {
    await expect(page).toHaveURL(/login/);
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  await login();
  await expect(page).toHaveURL(/onboarding/);
  for (let i = 0; i < 3; i++)
    await page.getByRole('button', { name: /Continue/ }).click();
  await page
    .getByRole('button', { name: /Start|Finish|Go to|Complete/ })
    .click();
  await expect(page).toHaveURL('http://localhost:5173/');
  await page.goto('/expenses/transactions');
  await expect(page.getByLabel('Persistent workspace')).toContainText('owner');
  const wid = await page.getByLabel('Persistent workspace').inputValue();
  const root = `/api/v1/workspaces/${wid}`;
  for (const [type, amount, description] of [
    ['income', '0.29', 'Acceptance fractional income'],
    ['expense', '-0.10', 'Acceptance fractional expense'],
  ]) {
    await page
      .getByRole('button', {
        name:
          info.project.name === 'desktop'
            ? '＋ Add Record'
            : '＋ Add Transaction',
        exact: true,
      })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Transaction date', { exact: true })
      .fill('2026-10-04');
    await dialog
      .getByLabel('Transaction type', { exact: true })
      .selectOption(type);
    await dialog.getByLabel('Signed amount', { exact: true }).fill(amount);
    await dialog.getByLabel('Description', { exact: true }).fill(description);
    await dialog.getByRole('button', { name: 'Save Transaction' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole('button', {
        name: `View transaction ${description}`,
        exact: true,
      }),
    ).toBeVisible();
  }
  // SQL is read-only, parameterized and uses the restricted application role.
  const db = new pg.Client({ connectionString: process.env.API_DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query(
      'SELECT amount_minor::text AS amount, booking_date::text AS date, currency FROM transactions WHERE workspace_id=$1 ORDER BY amount_minor',
      [wid],
    );
    expect(rows).toEqual([
      { amount: '-10', date: '2026-10-04', currency: 'AUD' },
      { amount: '29', date: '2026-10-04', currency: 'AUD' },
    ]);
  } finally {
    await db.end();
  }
  await page.getByRole('button', { name: 'Open profile', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/login/);
  expect((await page.request.get(root + '/accounts')).status()).toBe(401);
  await login();
  await expect(page).toHaveURL('http://localhost:5173/');
  const accounts = await page.request.get(root + '/accounts');
  expect(accounts.status()).toBe(200);
  expect((await accounts.json()).data[0].balanceMinor).toBe('19');
  await mkdir('test-results/block10j-layouts', { recursive: true });
  for (const path of ['/', '/dashboard']) {
    await page.goto(path + '?workspace=' + wid);
    await page.getByLabel('From date', { exact: true }).fill('2026-10-04');
    await page.getByLabel('To date', { exact: true }).fill('2026-10-04');
    await expect(page.locator('.income-kpis')).toContainText('AUD 0.29');
    await expect(page.locator('.income-kpis')).toContainText('AUD 0.10');
    await expect(page.locator('.income-kpis')).toContainText('AUD 0.19');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/block10j-layouts/${info.project.name}-${path === '/' ? 'home' : 'dashboard'}.png`,
      fullPage: true,
    });
    await page.getByLabel('From date', { exact: true }).fill('2026-10-05');
    await page.getByLabel('To date', { exact: true }).fill('2026-10-05');
    await expect(
      page.getByText('No transactions for this selection.', { exact: true }),
    ).toBeVisible();
  }
  expect(errors).toEqual([]);
});
