// Operator-only finite vocabulary. No request/user/workspace labels or raw errors.
const limits = {
  backupWarnHours: 26,
  backupCriticalHours: 48,
  restoreMaxDays: 30,
  storageWarnPercent: 80,
  storageCriticalPercent: 90,
  backlogWarn: 100,
  backlogCritical: 500,
  quotaWarnPercent: 80,
  heartbeatSeconds: 120,
  failureWarn: 5,
};
export function evaluateHealth(sample, overrides = {}) {
  const c = { ...limits, ...overrides };
  for (const [k, v] of Object.entries(c))
    if (!(k in limits) || !Number.isFinite(v) || v <= 0)
      throw new Error('Invalid monitoring threshold');
  const out = [];
  const add = (code, severity) => out.push({ code, severity });
  for (const k of ['api', 'database'])
    if (sample[k] !== true) add(k + '_unavailable', 'critical');
  for (const k of [
    'backupFailed',
    'backupCorrupt',
    'restoreFailed',
    'configurationFailed',
  ])
    if (sample[k] === true) add(k, 'critical');
  const band = (code, n, warn, critical) => {
    if (!Number.isFinite(n) || n < 0) add(code + '_unknown', 'warning');
    else if (n >= critical) add(code, 'critical');
    else if (n >= warn) add(code, 'warning');
  };
  band(
    'backup_age',
    sample.backupAgeHours,
    c.backupWarnHours,
    c.backupCriticalHours,
  );
  band(
    'restore_age',
    sample.restoreAgeDays,
    c.restoreMaxDays,
    c.restoreMaxDays * 2,
  );
  band(
    'storage',
    sample.storagePercent,
    c.storageWarnPercent,
    c.storageCriticalPercent,
  );
  band('backlog', sample.backlog, c.backlogWarn, c.backlogCritical);
  band('quota', sample.quotaPercent, c.quotaWarnPercent, 100);
  band(
    'delivery_failures',
    sample.deliveryFailures,
    c.failureWarn,
    c.failureWarn * 4,
  );
  band('http_5xx', sample.http5xxPercent, 5, 20);
  band('restarts', sample.restarts, 2, 5);
  if (sample.workerEnabled === true)
    band(
      'worker_stale',
      sample.heartbeatAgeSeconds,
      c.heartbeatSeconds,
      c.heartbeatSeconds * 3,
    );
  return out;
}
export const disabledAlerts = Object.freeze({
  async send() {
    return { accepted: false };
  },
});
export function fakeAlertReceiver() {
  const messages = [];
  return {
    messages,
    async send(value) {
      messages.push(structuredClone(value));
      return { accepted: true };
    },
  };
}
export function alertDispatcher({
  receiver = disabledAlerts,
  cooldownMs = 3600000,
  maxPerRun = 5,
  state = {},
} = {}) {
  if (
    !Number.isInteger(cooldownMs) ||
    cooldownMs < 1000 ||
    cooldownMs > 86400000 ||
    !Number.isInteger(maxPerRun) ||
    maxPerRun < 1 ||
    maxPerRun > 50
  )
    throw new Error('Invalid alert rate limit');
  // Persist returned state only in the operator's protected storage between one-shot runs.
  return {
    state,
    async dispatch(alerts, now = Date.now()) {
      const allowed = new Set(
        evaluateHealth({ workerEnabled: true }).map((x) => x.code),
      );
      for (const x of evaluateHealth({
        api: false,
        database: false,
        backupFailed: true,
        backupCorrupt: true,
        restoreFailed: true,
        configurationFailed: true,
        backupAgeHours: 100,
        restoreAgeDays: 100,
        storagePercent: 100,
        backlog: 1000,
        quotaPercent: 100,
        deliveryFailures: 100,
        http5xxPercent: 100,
        restarts: 10,
        workerEnabled: true,
        heartbeatAgeSeconds: 1000,
      }))
        allowed.add(x.code);
      let sent = 0,
        suppressed = 0,
        failed = 0;
      for (const { code, severity } of alerts) {
        if (!allowed.has(code) || !['warning', 'critical'].includes(severity))
          throw new Error('Invalid alert');
        const prior = state[code];
        if (
          sent + failed >= maxPerRun ||
          (prior && now - prior.at < cooldownMs && prior.severity === severity)
        ) {
          suppressed++;
          continue;
        }
        state[code] = { at: now, severity };
        try {
          const receipt = await receiver.send({ code, severity });
          if (receipt?.accepted) {
            state[code] = { at: now, severity };
            sent++;
          } else failed++;
        } catch {
          failed++;
        }
      }
      return { sent, suppressed, failed };
    },
  };
}
export async function databaseDiagnostics(db, dailyLimit = 100) {
  try {
    if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100)
      throw new Error('Invalid quota limit');
    // Aggregates only; capacity denominator must come from the hosting volume, not pg_database_size.
    const r = (
      await db.query(
        "SELECT pg_database_size(current_database())::text AS bytes,(SELECT count(*)::int FROM notification_outbox WHERE state IN ('pending','processing')) AS backlog,(SELECT count(*)::int FROM notification_outbox WHERE state='failed' AND created_at>now()-interval '1 day') AS failures,(SELECT COALESCE(max(GREATEST(daily,observed_daily)),0)::int FROM notification_provider_budget WHERE day_start>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS daily",
      )
    ).rows[0];
    return {
      database: true,
      databaseBytes: Number(r.bytes),
      backlog: r.backlog,
      deliveryFailures: r.failures,
      quotaPercent: (100 * r.daily) / dailyLimit,
    };
  } catch {
    return { database: false };
  }
}
export async function backupDiagnostics(store, key, now = Date.now()) {
  let newest = 0,
    corrupt = false;
  for (const id of await store.list()) {
    try {
      const m = await store.verify(id, key);
      newest = Math.max(newest, Date.parse(m.createdAt));
    } catch {
      corrupt = true;
    }
  }
  let restoreAgeDays,
    restoreFailed = false;
  try {
    const receipt = await store.rehearsal(key);
    if (receipt)
      restoreAgeDays = Math.max(
        0,
        (now - Date.parse(receipt.verifiedAt)) / 86400000,
      );
  } catch {
    restoreFailed = true;
  }
  return {
    restoreAgeDays,
    restoreFailed,
    backupAgeHours: newest ? Math.max(0, (now - newest) / 3600000) : undefined,
    backupCorrupt: corrupt,
  };
}

export async function apiDiagnostics(base, fetcher = fetch) {
  try {
    for (const path of ['/api/health', '/api/ready']) {
      const response = await fetcher(new URL(path, base), {
        signal: AbortSignal.timeout(2000),
        redirect: 'error',
      });
      if (!response.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}
