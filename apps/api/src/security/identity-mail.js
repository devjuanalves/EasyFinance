import { ApiError } from '../validation/contracts.js';
import { resolveTransport } from '../notifications/transport.js';
import { identityMessage } from '../notifications/templates.js';
export function identityDelivery(config, injected) {
  const transport = resolveTransport(config, injected);
  // Validate the origin even in disabled mode, retaining the existing boundary.
  const origin = new URL(config.webOrigin);
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.origin !== config.webOrigin
  )
    throw new Error('Invalid application origin');
  return {
    available: Boolean(transport),
    provider: transport?.name || null,
    async send(input) {
      if (!transport)
        throw new ApiError(
          503,
          'DELIVERY_UNAVAILABLE',
          'Email delivery is unavailable. No message has been sent.',
        );
      const envelope = input.envelope || identityMessage(config, input);
      return transport.send({
        ...envelope,
        idempotencyKey: input.idempotencyKey,
        signal: input.signal,
        expiresAt: input.expiresAt,
        createdAt: input.createdAt,
      });
    },
  };
}
