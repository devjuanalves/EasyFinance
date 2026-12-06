import { reserveDelivery, observeDelivery } from './budget.js';
import { randomUUID } from 'node:crypto';
import { payloadCipher } from './crypto.js';
import { identityDelivery } from '../security/identity-mail.js';
import { tokenHash } from '../security/http.js';
const terminal = (state, failure = null) => ({
  state,
  failure,
  completedAt: new Date(),
  leaseOwner: null,
  leaseUntil: null,
  nonce: null,
  ciphertext: null,
  tag: null,
});
export function deliveryWorker(db, config, transport) {
  const delivery = identityDelivery(config, transport),
    cipher = payloadCipher(config);
  let stopping = false,
    active = null;
  async function claim() {
    const owner = randomUUID();
    return db.$transaction(async (tx) => {
      const rows =
        await tx.$queryRaw`SELECT id FROM notification_outbox WHERE (state='pending' AND eligible_at<=CURRENT_TIMESTAMP) OR (state='processing' AND lease_until<=CURRENT_TIMESTAMP) ORDER BY eligible_at,id FOR UPDATE SKIP LOCKED LIMIT 1`;
      if (!rows.length) return null;
      const row = await tx.notificationOutbox.findUnique({
        where: { id: rows[0].id },
      });
      if (row.expiresAt <= new Date() || row.attempts >= row.maxAttempts) {
        await tx.notificationOutbox.update({
          where: { id: row.id },
          data: terminal(
            row.expiresAt <= new Date() ? 'expired' : 'failed',
            row.expiresAt <= new Date() ? 'expired' : 'exhausted',
          ),
        });
        return { terminal: true };
      }
      if (
        (row.provider || delivery.provider) &&
        (row.provider !== delivery.provider ||
          Date.now() - row.createdAt.getTime() >= 23 * 3600000)
      ) {
        await tx.notificationOutbox.update({
          where: { id: row.id },
          data: terminal('failed', 'permanent'),
        });
        return { terminal: true };
      }
      if (row.provider) {
        const next = await reserveDelivery(tx, row.provider, config.email);
        if (next) {
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data:
              next >= row.expiresAt
                ? terminal('expired', 'expired')
                : {
                    state: 'pending',
                    leaseOwner: null,
                    leaseUntil: null,
                    eligibleAt: next,
                  },
          });
          return { deferred: true };
        }
      }
      return tx.notificationOutbox.update({
        where: { id: row.id },
        data: {
          state: 'processing',
          leaseOwner: owner,
          leaseUntil: new Date(Date.now() + 30000),
          attempts: { increment: 1 },
          leaseRecoveries: { increment: row.state === 'processing' ? 1 : 0 },
        },
      });
    });
  }
  async function process(row) {
    // Same user lock as proof consumption. A bounded adapter call serializes acceptance
    // with reset/verification; the lease protects ownership after a process crash.
    return db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT ef_lock_notification_identity(${row.userId}::uuid)`;
        await tx.$queryRaw`SELECT id FROM notification_outbox WHERE id=${row.id}::uuid FOR UPDATE`;
        const current = await tx.notificationOutbox.findUnique({
          where: { id: row.id },
        });
        if (
          current.state !== 'processing' ||
          current.leaseOwner !== row.leaseOwner ||
          current.leaseUntil <= new Date()
        )
          return;
        const proof = await (
          row.type === 'reset'
            ? tx.passwordResetToken
            : tx.emailVerificationToken
        ).findUnique({
          where: { id: row.resetTokenId || row.verificationTokenId },
        });
        const user = await tx.user.findUnique({
          where: { id: row.userId },
          select: { id: true, email: true, status: true },
        });
        if (
          current.expiresAt <= new Date(Date.now() + 5000) ||
          proof.expiresAt <= new Date(Date.now() + 5000)
        ) {
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: terminal('expired', 'expired'),
          });
          return;
        }
        let payload;
        try {
          payload = cipher.open(current);
        } catch {
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: terminal('failed', 'crypto'),
          });
          return;
        }
        if (
          proof.userId !== row.userId ||
          proof.usedAt ||
          user.status !== 'active' ||
          tokenHash(
            (row.type === 'reset' ? 'reset:' : 'verify:') + payload.token,
          ) !== proof.tokenHash ||
          (row.type === 'reset'
            ? user.email !== payload.email
            : proof.email !== payload.email ||
              proof.originalEmail !== user.email)
        ) {
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: terminal('cancelled', 'invalid_proof'),
          });
          return;
        }
        const controller = new AbortController();
        let timer;
        try {
          const result = await Promise.race([
            delivery.send({
              type: row.type,
              expiresAt: row.expiresAt,
              createdAt: row.createdAt,
              ...payload,
              idempotencyKey: row.id,
              signal: controller.signal,
            }),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                controller.abort();
                reject(
                  Object.assign(new Error('Adapter timeout'), {
                    category: 'timeout',
                  }),
                );
              }, 5000);
            }),
          ]);
          if (result?.accepted !== true)
            throw Object.assign(new Error('Adapter did not acknowledge'), {
              category: 'temporary',
            });
          if (row.provider) {
            if (result.provider !== row.provider || !result.messageId)
              throw new Error('Invalid provider acknowledgment');
            await observeDelivery(tx, row.provider, result);
          }
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: {
              ...terminal('accepted'),
              ...(row.provider
                ? {
                    providerMessageId: result.messageId,
                    deliveryStatus: 'accepted',
                  }
                : {}),
            },
          });
        } catch (error) {
          if (row.provider) await observeDelivery(tx, row.provider, error);
          const failure = ['permanent', 'timeout'].includes(error.category)
            ? error.category
            : 'temporary';
          const final =
            failure === 'permanent' || current.attempts >= current.maxAttempts;
          await tx.notificationOutbox.update({
            where: { id: row.id },
            data: final
              ? {
                  ...terminal('failed', failure),
                  temporaryFailures: {
                    increment: failure === 'permanent' ? 0 : 1,
                  },
                }
              : {
                  state: 'pending',
                  failure,
                  leaseOwner: null,
                  leaseUntil: null,
                  temporaryFailures: { increment: 1 },
                  eligibleAt: new Date(
                    Date.now() +
                      Math.max(
                        Math.min(300000, 1000 * 2 ** current.attempts),
                        error.retryAfterMs || 0,
                      ) +
                      Math.floor(Math.random() * 500),
                  ),
                },
          });
          if (final) {
            await (
              row.type === 'reset'
                ? tx.passwordResetToken
                : tx.emailVerificationToken
            ).update({ where: { id: proof.id }, data: { usedAt: new Date() } });
            await tx.accountSecurityEvent.createMany({
              data: { action: 'delivery_failed', userId: row.userId },
            });
          }
        } finally {
          clearTimeout(timer);
        }
      },
      { maxWait: 2000, timeout: 10000 },
    );
  }
  async function batch(limit) {
    if (!delivery.available || !cipher) return { processed: 0, disabled: true };
    let processed = 0;
    while (!stopping && processed < limit) {
      const row = await claim();
      if (!row || row.deferred) break;
      if (!row.terminal) await process(row);
      processed++;
    }
    return { processed, disabled: false };
  }
  return {
    async runOnce(limit = 10) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 50)
        throw new Error('Batch size must be 1–50');
      if (stopping) return { processed: 0, stopped: true };
      if (active) throw new Error('Worker already running');
      active = batch(limit);
      try {
        return await active;
      } finally {
        active = null;
      }
    },
    async stop() {
      stopping = true;
      if (active) await active;
    },
  };
}
export async function deliveryMetrics(db) {
  const rows =
    await db.$queryRaw`SELECT state,count(*)::int AS count,COALESCE(sum(attempts),0)::int AS attempts,COALESCE(sum(temporary_failures),0)::int AS temporary_failures,COALESCE(sum(lease_recoveries),0)::int AS lease_recoveries FROM notification_outbox GROUP BY state ORDER BY state`;
  const age =
    await db.$queryRaw`SELECT COALESCE(EXTRACT(EPOCH FROM CURRENT_TIMESTAMP-min(created_at)),0)::int AS seconds FROM notification_outbox WHERE state IN ('pending','processing')`;
  return { states: rows, oldestPendingSeconds: Math.max(0, age[0].seconds) };
}
// Maintenance only through a separately privileged operator, never the API role.
export async function pruneDeliveryHistory(db) {
  return db.$executeRaw`DELETE FROM notification_outbox WHERE id IN (SELECT id FROM notification_outbox WHERE completed_at<CURRENT_TIMESTAMP-interval '30 days' ORDER BY completed_at LIMIT 1000)`;
}
// Explicit maintenance works even when transport is disabled. Skip active leases.
export async function expireDeliveryPayloads(db) {
  return db.$executeRaw`UPDATE notification_outbox SET state='expired',failure='expired',completed_at=CURRENT_TIMESTAMP,lease_owner=NULL,lease_until=NULL,nonce=NULL,ciphertext=NULL,tag=NULL WHERE id IN (SELECT id FROM notification_outbox WHERE expires_at<=CURRENT_TIMESTAMP AND (state='pending' OR (state='processing' AND lease_until<=CURRENT_TIMESTAMP)) ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`;
}
