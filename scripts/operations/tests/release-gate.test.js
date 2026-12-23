import test from 'node:test';
import assert from 'node:assert/strict';
import { approveChecks, checkRelease } from '../../beta/release-check.js';
const sha = 'a'.repeat(40);
const run = {
  head_sha: sha,
  head_branch: 'feat/beta-11b',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
};
const jobs = ['quality', 'demo-browser', 'database-api'].map((name) => ({
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
}));
test('release accepts all required checks for exact commit', () =>
  assert.doesNotThrow(() => approveChecks(sha, run, jobs)));
for (const conclusion of ['cancelled', 'skipped', 'neutral', 'failure', null]) {
  test(`release rejects ${conclusion} required job despite successful workflow`, () =>
    assert.throws(() =>
      approveChecks(sha, run, [{ ...jobs[0], conclusion }, ...jobs.slice(1)]),
    ));
}
test('release rejects missing, duplicate, pending or wrong-commit checks', () => {
  for (const list of [
    jobs.slice(1),
    [...jobs, jobs[0]],
    [{ ...jobs[0], status: 'in_progress' }, ...jobs.slice(1)],
    [{ ...jobs[0], head_sha: 'b'.repeat(40) }, ...jobs.slice(1)],
  ])
    assert.throws(() => approveChecks(sha, run, list));
});
test('release fails closed without Git provenance before network access', async () => {
  await assert.rejects(
    checkRelease({}, () => assert.fail('network must not run')),
  );
});
test('release rejects latest cancelled run rather than older success', async () => {
  let calls = 0;
  await assert.rejects(
    checkRelease(
      { RAILWAY_GIT_COMMIT_SHA: sha, RELEASE_GITHUB_TOKEN: 'fictional' },
      async () => ({
        ok: true,
        json: async () =>
          ++calls === 1
            ? {
                total_count: 2,
                workflow_runs: [
                  { ...run, id: 1, run_attempt: 2, conclusion: 'cancelled' },
                  run,
                ],
              }
            : { total_count: 3, jobs },
      }),
    ),
  );
});

test('release requires stable successful run through final verification', async () => {
  let calls = 0;
  const r = { ...run, id: 1, run_attempt: 1 };
  await checkRelease(
    { RAILWAY_GIT_COMMIT_SHA: sha, RELEASE_GITHUB_TOKEN: 'fictional' },
    async () => ({
      ok: true,
      json: async () =>
        ++calls === 2
          ? { total_count: 3, jobs }
          : { total_count: 1, workflow_runs: [r] },
    }),
  );
  assert.equal(calls, 3);
});
test('release rejects a rerun started while checks were being inspected', async () => {
  let calls = 0;
  const r = { ...run, id: 1, run_attempt: 1 };
  await assert.rejects(
    checkRelease(
      { RAILWAY_GIT_COMMIT_SHA: sha, RELEASE_GITHUB_TOKEN: 'fictional' },
      async () => ({
        ok: true,
        json: async () => {
          calls++;
          return calls === 2
            ? { total_count: 3, jobs }
            : {
                total_count: 1,
                workflow_runs: [
                  calls === 3 ? { ...r, run_attempt: 2, status: 'queued' } : r,
                ],
              };
        },
      }),
    ),
  );
});
