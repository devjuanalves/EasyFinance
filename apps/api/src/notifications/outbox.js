import { randomUUID } from 'node:crypto';
import { payloadCipher } from './crypto.js';
export function notificationQueue(config) {
  const cipher = payloadCipher(config);
  return {
    available: Boolean(cipher),
    async enqueue(tx, token, type, email, raw) {
      if (!cipher) throw new Error('Outbox encryption is unavailable');
      const row = {
        id: randomUUID(),
        userId: token.userId,
        type,
        expiresAt: token.expiresAt,
        resetTokenId: type === 'reset' ? token.id : null,
        verificationTokenId: type === 'reset' ? null : token.id,
      };
      return tx.notificationOutbox.create({
        data: { ...row, ...cipher.seal(row, { email, token: raw }) },
      });
    },
  };
}
