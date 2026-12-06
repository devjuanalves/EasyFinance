import { ApiError } from '../validation/contracts.js';
const rank = {
  accepted: 0,
  sent: 1,
  delayed: 2,
  delivered: 3,
  failed: 4,
  bounced: 5,
  suppressed: 6,
  complained: 7,
};
export async function recordDeliveryEvent(db, event) {
  return db.$transaction(async (tx) => {
    const rows =
      await tx.$queryRaw`SELECT id FROM notification_outbox WHERE provider=${event.provider} AND provider_message_id=${event.messageId} FOR UPDATE`;
    // Includes the webhook-before-ack-commit race: let the provider retry.
    if (!rows.length)
      throw new ApiError(
        503,
        'DELIVERY_EVENT_PENDING',
        'Delivery event cannot yet be matched.',
      );
    const row = await tx.notificationOutbox.findUnique({
      where: { id: rows[0].id },
    });
    if (
      row.state !== 'accepted' ||
      event.date.getTime() < row.createdAt.getTime() - 300000
    )
      throw new ApiError(400, 'WEBHOOK_INVALID', 'Invalid delivery event.');
    if (row.providerEventIds.includes(event.id)) return { received: true };
    if (row.providerEventIds.length >= 128)
      throw new ApiError(
        503,
        'DELIVERY_EVENT_REVIEW',
        'Delivery event requires review.',
      );
    const newer =
      (!row.providerEventAt || event.date >= row.providerEventAt) &&
      rank[event.status] >= rank[row.deliveryStatus];
    await tx.notificationOutbox.update({
      where: { id: row.id },
      data: {
        providerEventIds: { push: event.id },
        ...(newer
          ? { deliveryStatus: event.status, providerEventAt: event.date }
          : {}),
      },
    });
    return { received: true };
  });
}
