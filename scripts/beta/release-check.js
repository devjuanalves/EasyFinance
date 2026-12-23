const required = ['quality', 'demo-browser', 'database-api'];
export function approveChecks(sha, run, jobs) {
  if (
    !/^[a-f0-9]{40}$/.test(sha || '') ||
    run?.head_sha !== sha ||
    run?.head_branch !== 'feat/beta-11b' ||
    run?.event !== 'push' ||
    run?.status !== 'completed' ||
    run?.conclusion !== 'success' ||
    !Array.isArray(jobs) ||
    required.some((name) => {
      const matches = jobs.filter((j) => j.name === name);
      return (
        matches.length !== 1 ||
        matches[0].status !== 'completed' ||
        matches[0].conclusion !== 'success' ||
        matches[0].head_sha !== sha
      );
    })
  )
    throw new Error('Required release checks are not successful');
}
export async function checkRelease(source = process.env, fetcher = fetch) {
  const sha = source.RAILWAY_GIT_COMMIT_SHA;
  if (!/^[a-f0-9]{40}$/.test(sha || '') || !source.RELEASE_GITHUB_TOKEN)
    throw new Error('Release provenance unavailable');
  const base = 'https://api.github.com/repos/devjuanalves/EasyFinance';
  async function get(path) {
    const r = await fetcher(base + path, {
      headers: {
        Authorization: `Bearer ${source.RELEASE_GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error('Release evidence unavailable');
    return r.json();
  }
  const runs = await get(
    `/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=100`,
  );
  if (!runs.total_count || runs.total_count > 100)
    throw new Error('Ambiguous release evidence');
  // GitHub returns newest first. Never accept an older successful run over a failed rerun.
  const run = runs.workflow_runs?.[0];
  if (!Number.isSafeInteger(run?.id) || !Number.isSafeInteger(run?.run_attempt))
    throw new Error('Missing release run');
  const result = await get(
    `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  if (result.total_count > 100 || result.total_count !== result.jobs?.length)
    throw new Error('Incomplete release jobs');
  approveChecks(sha, run, result.jobs);
  const current = await get(
    `/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=100`,
  );
  const latest = current.workflow_runs?.[0];
  if (latest?.id !== run.id || latest?.run_attempt !== run.run_attempt)
    throw new Error('Release checks changed during verification');
  approveChecks(sha, latest, result.jobs);
}
