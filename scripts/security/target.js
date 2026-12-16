import { disposableDatabaseUrl } from '../../database/scripts/safety.js';
// Assessment tooling never accepts the developer database or an arbitrary host.
export function assessmentTarget(env = process.env) {
  if (env.EASYFINANCE_ASSESSMENT !== 'yes')
    throw new Error('Explicit isolated assessment acknowledgment required.');
  const admin = new URL(disposableDatabaseUrl(env));
  const runtime = new URL(
    disposableDatabaseUrl({ ...env, DATABASE_URL: env.API_DATABASE_URL }),
  );
  if (
    admin.hostname !== '127.0.0.1' ||
    admin.pathname !== '/easyfinance_test_disposable_ci' ||
    runtime.hostname !== admin.hostname ||
    runtime.port !== admin.port ||
    runtime.pathname !== admin.pathname ||
    env.EMAIL_PROVIDER !== 'disabled' ||
    env.EMAIL_SENDING_ENABLED !== 'false'
  )
    throw new Error(
      'Assessment requires matching isolated CI targets and disabled email.',
    );
  return {
    host: admin.hostname,
    port: admin.port || '5432',
    database: admin.pathname.slice(1),
  };
}
