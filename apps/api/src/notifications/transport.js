import { resendAdapter } from './providers/resend.js';
export function resolveTransport(config, injected) {
  if (injected) {
    if (
      config.nodeEnv !== 'test' ||
      injected.kind !== 'test' ||
      typeof injected.send !== 'function'
    )
      throw new Error(
        'Only an explicitly injected isolated test transport is supported.',
      );
    return injected;
  }
  if (!config.email?.enabled) return null;
  return resendAdapter(config.email);
}
