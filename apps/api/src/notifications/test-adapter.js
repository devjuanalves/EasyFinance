// Constructor injection only. No HTTP mailbox, file sink, environment switch or network.
export function memoryAdapter(config) {
  if (config.nodeEnv !== 'test')
    throw new Error('Memory delivery is test-only');
  const accepted = new Set(),
    messages = [];
  return {
    kind: 'test',
    messages,
    async send(message) {
      if (message.signal?.aborted)
        throw Object.assign(new Error('Interrupted'), { category: 'timeout' });
      if (!message.idempotencyKey) throw new Error('Idempotency key required');
      if (!accepted.has(message.idempotencyKey)) {
        accepted.add(message.idempotencyKey);
        messages.push(message);
      }
      return { accepted: true };
    },
  };
}
