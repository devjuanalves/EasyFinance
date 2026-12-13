import { env } from '../config/env.js';
import { integer } from '../config/hosting.js';
import { createWorkerClient } from './client.js';
import { diagnoseRuntime } from '../db/runtime.js';
import { deliveryWorker } from './worker.js';
import { runWorkerLoop } from './loop.js';
let db;
const controller = new AbortController();
let deadline;
const stop = () => {
  if (controller.signal.aborted) return;
  controller.abort();
  deadline = setTimeout(() => process.exit(1), env.shutdownMs).unref();
};
try {
  if (
    process.env.NOTIFICATION_WORKER_ENABLED !== 'true' ||
    !env.email.enabled
  ) {
    console.log(
      JSON.stringify({
        event: 'email_worker_disabled',
        timestamp: new Date().toISOString(),
      }),
    );
  } else {
    const pollMs = integer(
      process.env.WORKER_POLL_MS,
      5000,
      1000,
      60000,
      'WORKER_POLL_MS',
    );
    db = createWorkerClient({
      ...process.env,
      DB_POOL_MAX: process.env.DB_POOL_MAX ?? '2',
    });
    await diagnoseRuntime(db);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    await runWorkerLoop({
      worker: deliveryWorker(db, env),
      signal: controller.signal,
      pollMs,
      report: (event) =>
        console.log(
          JSON.stringify({ event, timestamp: new Date().toISOString() }),
        ),
    });
  }
} catch {
  console.error(
    JSON.stringify({
      event: 'email_worker_failed',
      timestamp: new Date().toISOString(),
    }),
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
  clearTimeout(deadline);
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
