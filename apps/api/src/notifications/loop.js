import { setTimeout as delay } from 'node:timers/promises';
// One in-flight batch. Polling is interruptible; failures leave leases recoverable.
export async function runWorkerLoop({
  worker,
  signal,
  pollMs = 5000,
  batchSize = 10,
  report = () => {},
}) {
  const abort = () => {
    void worker.stop().catch(() => {});
  };
  signal.addEventListener('abort', abort, { once: true });
  try {
    while (!signal.aborted) {
      try {
        await worker.runOnce(batchSize);
        report('email_worker_heartbeat');
      } catch {
        report('email_worker_unavailable');
      }
      try {
        await delay(pollMs, undefined, { signal });
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
      }
    }
  } finally {
    signal.removeEventListener('abort', abort);
    await worker.stop();
  }
}
