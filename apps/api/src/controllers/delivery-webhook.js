import { verifyResendWebhook } from '../notifications/providers/resend-webhook.js';
import { recordDeliveryEvent } from '../notifications/events.js';
import { ApiError } from '../validation/contracts.js';
export const deliveryWebhook = (db, config) => async (req, res, next) => {
  try {
    if (
      !db ||
      config.email?.provider !== 'resend' ||
      !config.email.webhookSecret
    )
      throw new ApiError(
        503,
        'WEBHOOK_DISABLED',
        'Delivery events are unavailable.',
      );
    const event = verifyResendWebhook(
      req.body,
      req.headers,
      config.email.webhookSecret,
    );
    res.json({ data: await recordDeliveryEvent(db, event) });
  } catch (error) {
    next(error);
  }
};
