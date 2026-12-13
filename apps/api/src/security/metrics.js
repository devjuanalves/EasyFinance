// Fixed-cardinality process-local counters; no paths, users, bodies or headers.
export function httpMetrics({
  sink = console.log,
  now = Date.now,
  windowMs = 60000,
} = {}) {
  let start = now(),
    requests = 0,
    serverErrors = 0;
  return (_req, res, next) => {
    res.once('finish', () => {
      requests++;
      if (res.statusCode >= 500) serverErrors++;
      if (now() - start >= windowMs || requests >= 1000) {
        sink(
          JSON.stringify({
            event: 'http_window',
            timestamp: new Date(now()).toISOString(),
            requests,
            serverErrors,
          }),
        );
        start = now();
        requests = 0;
        serverErrors = 0;
      }
    });
    next();
  };
}
