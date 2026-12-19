import { randomBytes, randomUUID } from 'node:crypto';
// Isolate each viewport's API process and in-memory IP limiter. Do not weaken
// production limits or erase shared PostgreSQL throttling state for tests.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
// Isolated browser fixture key only; never written to disk or printed.
process.env.MFA_KEY_ID = 'browser-test';
process.env.MFA_KEYS_JSON = JSON.stringify({
  'browser-test': randomBytes(32).toString('hex'),
});
// Only this fictional account is mandated; ordinary regression users remain optional.
process.env.MFA_ENFORCEMENT = 'cohort';
const args = process.argv.slice(2);
const selectedProject = args.some(
  (arg) => arg === '--project' || arg.startsWith('--project='),
);
const projects = selectedProject ? [null] : ['desktop', 'mobile'];
const reports = [];
for (const project of projects) {
  process.env.MFA_REQUIRED_USER_IDS = randomUUID();
  const mode = project ? `api-${project}` : 'api';
  const reportPath = `test-results/ci-safe/${mode}.json`;
  if (process.env.CI && existsSync(reportPath)) unlinkSync(reportPath);
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      '--config',
      'playwright.api.config.js',
      ...args,
      ...(project
        ? [`--project=${project}`, `--output=test-results/api-runs/${project}`]
        : []),
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, EASYFINANCE_BROWSER_MODE: mode },
    },
  );
  if (result.error || result.status !== 0) process.exitCode = 1;
  if (process.env.CI && existsSync(reportPath))
    reports.push(JSON.parse(readFileSync(reportPath, 'utf8')));
}
if (process.env.CI && reports.length)
  writeFileSync(
    'test-results/ci-safe/api.json',
    JSON.stringify(
      {
        status: process.exitCode ? 'failed' : 'passed',
        tests: reports.flatMap((report) => report.tests),
      },
      null,
      2,
    ),
  );
