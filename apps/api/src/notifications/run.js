import { budgetMetrics } from './budget.js';
// Explicit one-batch operator entrypoint. Never started by the API or dev command.
import { env } from '../config/env.js';
import { createWorkerClient } from './client.js';
import { diagnoseRuntime } from '../db/runtime.js';
import { deliveryWorker } from './worker.js';
let db, worker;
try {
  if (!env.email.enabled) {
    console.log(JSON.stringify({ event: 'email_worker_disabled' }));
  } else {
    db = createWorkerClient();
    await diagnoseRuntime(db);
    worker = deliveryWorker(db, env);
    const stop = () => {
      void worker.stop().catch(() => {});
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    await worker.runOnce(10);
    await worker.stop();
    const usage = (await budgetMetrics(db, env.email)).find(
      (r) => r.provider === env.email.provider,
    );
    if (usage)
      console.log(
        JSON.stringify({
          event: usage.alert ? 'email_limit_alert' : 'email_usage',
          ...usage,
        }),
      );
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
    console.log(JSON.stringify({ event: 'email_batch_completed' }));
  }
} catch {
  console.error(JSON.stringify({ event: 'email_worker_failed' }));
  process.exitCode = 1;
} finally {
  await worker?.stop();
  await db?.$disconnect();
}
