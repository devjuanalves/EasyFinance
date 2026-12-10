import { isIP } from 'node:net';
export function integer(value, fallback, min, max, name) {
  const n = Number(value ?? fallback);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`Invalid ${name}`);
  return n;
}
export function hostingConfig(source, nodeEnv, webOrigin) {
  const host = source.API_HOST ?? '127.0.0.1';
  if (!['127.0.0.1', '0.0.0.0', '::1', '::'].includes(host))
    throw new Error('Invalid API_HOST');
  const appEnv = source.APP_ENV ?? (nodeEnv === 'production' ? '' : nodeEnv);
  if (
    !['development', 'test', 'staging', 'production'].includes(appEnv) ||
    ['staging', 'production'].includes(appEnv) !== (nodeEnv === 'production')
  )
    throw new Error('APP_ENV and NODE_ENV must agree');
  if (source.SERVE_WEB && !['true', 'false'].includes(source.SERVE_WEB))
    throw new Error('Invalid SERVE_WEB');
  const serveWeb = source.SERVE_WEB === 'true';
  const proxies =
    source.TRUSTED_PROXY_CIDRS?.split(',').map((x) => x.trim()) || [];
  for (const cidr of proxies) {
    const [ip, bits, extra] = cidr.split('/');
    const version = isIP(ip);
    if (
      !version ||
      extra ||
      (bits !== undefined &&
        (!/^\d+$/.test(bits) ||
          Number(bits) < 8 ||
          Number(bits) > (version === 4 ? 32 : 128)))
    )
      throw new Error(
        'Use explicit narrow proxy IPs/CIDRs, never blanket or hop-count trust',
      );
  }
  if (nodeEnv === 'production') {
    const origin = new URL(webOrigin);
    if (['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
      throw new Error('Production requires an explicit public origin');
    if (source.PUBLIC_API_ORIGIN !== webOrigin)
      throw new Error('This release requires same-origin frontend/API hosting');
    if (!serveWeb)
      throw new Error('Production requires the reviewed API-mode static build');
    if (!source.OUTBOX_KEYS_JSON || !source.OUTBOX_KEY_ID)
      throw new Error(
        'Production requires encryption key custody even with delivery disabled',
      );
    const keys = JSON.parse(source.OUTBOX_KEYS_JSON);
    if (
      Object.values(keys).some((k) => new Set(k).size < 8) ||
      new Set(source.IDENTITY_RATE_SECRET).size < 8
    )
      throw new Error('Placeholder identity/encryption keys are forbidden');
  }
  return {
    host,
    appEnv,
    serveWeb,
    trustedProxies: proxies.length ? proxies : false,
    shutdownMs: integer(
      source.SHUTDOWN_TIMEOUT_MS,
      10000,
      6000,
      30000,
      'SHUTDOWN_TIMEOUT_MS',
    ),
  };
}
