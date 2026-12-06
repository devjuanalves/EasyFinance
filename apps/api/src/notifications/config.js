const address =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;
export const validAddress = (value) =>
  typeof value === 'string' &&
  value.length <= 254 &&
  address.test(value) &&
  !value.includes('..');
export function emailConfig(source = {}) {
  const provider = source.EMAIL_PROVIDER ?? 'disabled';
  if (
    !['disabled', 'resend'].includes(provider) ||
    !['true', 'false'].includes(source.EMAIL_SENDING_ENABLED ?? 'false')
  )
    throw new Error('Invalid email configuration');
  const enabled = source.EMAIL_SENDING_ENABLED === 'true';
  const integer = (key, fallback, max) => {
    const v = Number(source[key] ?? fallback);
    if (!Number.isInteger(v) || v < 1 || v > max)
      throw new Error('Invalid email limits');
    return v;
  };
  const dailyHard = integer('EMAIL_DAILY_HARD_LIMIT', 100, 100),
    monthlyHard = integer('EMAIL_MONTHLY_HARD_LIMIT', 3000, 3000);
  const dailySoft = integer('EMAIL_DAILY_SOFT_LIMIT', 80, dailyHard),
    monthlySoft = integer('EMAIL_MONTHLY_SOFT_LIMIT', 2400, monthlyHard);
  const apiKey = source.RESEND_API_KEY,
    from = source.RESEND_FROM_EMAIL,
    webhookSecret = source.RESEND_WEBHOOK_SECRET;
  if (webhookSecret && !/^whsec_[A-Za-z0-9+/]{32,}={0,2}$/.test(webhookSecret))
    throw new Error('Invalid webhook configuration');
  if (
    enabled &&
    (provider !== 'resend' ||
      !/^re_[A-Za-z0-9_-]{20,}$/.test(apiKey || '') ||
      !validAddress(from) ||
      /@(.*\.)?(example\.(com|net|org|test)|resend\.dev|localhost)$/i.test(
        from,
      ) ||
      source.EMAIL_ACTIVATION_APPROVED !== 'yes' ||
      source.EMAIL_DOMAIN_VERIFIED !== 'yes' ||
      source.EMAIL_TRACKING_DISABLED !== 'yes' ||
      !webhookSecret)
  )
    throw new Error('Email activation prerequisites are missing or invalid');
  return {
    provider,
    enabled,
    apiKey,
    from,
    webhookSecret,
    dailyHard,
    monthlyHard,
    dailySoft,
    monthlySoft,
  };
}
