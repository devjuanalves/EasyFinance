// Consumes bounded operator-supplied JSON lines; outputs only finite aggregates.
export function logSignals(text, now = Date.now(), windowMs = 3600000) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 1024 * 1024)
    throw new Error('Bounded operational log required');
  let lastHeartbeat = 0,
    restarts = 0,
    requests = 0,
    serverErrors = 0,
    backupFailed = false,
    restoreFailed = false,
    configurationFailed = false;
  for (const line of text.split('\n')) {
    let x;
    try {
      x = JSON.parse(line);
    } catch {
      continue;
    }
    const at = Date.parse(x.timestamp);
    if (!Number.isFinite(at) || at > now || now - at > windowMs) continue;
    if (x.event === 'email_worker_heartbeat')
      lastHeartbeat = Math.max(lastHeartbeat, at);
    if (x.event === 'startup') restarts++;
    if (x.event === 'backup_failed') backupFailed = true;
    if (x.event === 'restore_failed') restoreFailed = true;
    if (['startup_failed', 'email_worker_failed'].includes(x.event))
      configurationFailed = true;
    if (
      x.event === 'http_window' &&
      Number.isSafeInteger(x.requests) &&
      x.requests >= 0 &&
      x.requests <= 1000000 &&
      Number.isSafeInteger(x.serverErrors) &&
      x.serverErrors >= 0 &&
      x.serverErrors <= x.requests
    ) {
      requests += x.requests;
      serverErrors += x.serverErrors;
    }
  }
  return {
    heartbeatAgeSeconds: lastHeartbeat
      ? (now - lastHeartbeat) / 1000
      : undefined,
    restarts,
    http5xxPercent: requests ? (100 * serverErrors) / requests : undefined,
    backupFailed,
    restoreFailed,
    configurationFailed,
  };
}
