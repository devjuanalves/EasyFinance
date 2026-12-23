// Read-only checks of the approved beta origin. No cookies or account actions.
import { apiDiagnostics } from '../operations/monitoring.js';
import { isIP } from 'node:net';
export const betaOrigin = 'https://easyfinance-web-beta.up.railway.app';
export async function betaAvailability(fetcher = fetch, source = process.env) {
  const origin = new URL(source.BETA_MONITOR_ORIGIN || betaOrigin);
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/' ||
    origin.port ||
    isIP(origin.hostname) ||
    !origin.hostname.includes('.') ||
    origin.hostname.endsWith('.localhost')
  )
    throw new Error('Explicit public HTTPS monitor origin required');
  return {
    event: 'beta_availability',
    available: await apiDiagnostics(origin, fetcher),
  };
}
