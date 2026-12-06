export const windows = (now = new Date()) => ({
  day: new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ),
  month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
  nextDay: new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ),
  nextMonth: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
});
export async function reserveDelivery(tx, provider, limits, now = new Date()) {
  const w = windows(now);
  await tx.$executeRaw`INSERT INTO notification_provider_budget(id,day_start,month_start,blocked_until) VALUES(${provider},${w.day},${w.month},${now}) ON CONFLICT DO NOTHING`;
  await tx.$queryRaw`SELECT id FROM notification_provider_budget WHERE id=${provider} FOR UPDATE`;
  let b = await tx.notificationProviderBudget.findUnique({
    where: { id: provider },
  });
  const data = {};
  if (b.dayStart < w.day)
    Object.assign(data, { dayStart: w.day, daily: 0, observedDaily: 0 });
  if (b.monthStart < w.month)
    Object.assign(data, {
      monthStart: w.month,
      monthly: 0,
      observedMonthly: 0,
    });
  if (Object.keys(data).length)
    b = await tx.notificationProviderBudget.update({
      where: { id: provider },
      data,
    });
  if (b.blockedUntil > now) return b.blockedUntil;
  if (
    Math.max(b.daily, b.observedDaily) >=
    Math.min(limits.dailySoft, limits.dailyHard)
  )
    return w.nextDay;
  if (
    Math.max(b.monthly, b.observedMonthly) >=
    Math.min(limits.monthlySoft, limits.monthlyHard)
  )
    return w.nextMonth;
  // Count attempts conservatively, including ambiguous outcomes and retries.
  await tx.notificationProviderBudget.update({
    where: { id: provider },
    data: {
      daily: { increment: 1 },
      monthly: { increment: 1 },
      observedDaily: { increment: 1 },
      observedMonthly: { increment: 1 },
      blockedUntil: new Date(now.getTime() + 1000),
    },
  });
  return null;
}
export async function observeDelivery(tx, provider, result, now = new Date()) {
  await tx.$queryRaw`SELECT id FROM notification_provider_budget WHERE id=${provider} FOR UPDATE`;
  const b = await tx.notificationProviderBudget.findUnique({
    where: { id: provider },
  });
  if (!b) return;
  const usage = result?.usage || {},
    w = windows(now);
  let until = Math.max(
    b.blockedUntil.getTime(),
    now.getTime() +
      Math.max(result?.retryAfterMs || 0, usage.retryAfterMs || 0),
  );
  if (result?.quota === 'day') until = Math.max(until, w.nextDay.getTime());
  if (result?.quota === 'month') until = Math.max(until, w.nextMonth.getTime());
  if (result?.configuration === true)
    until = Math.max(until, now.getTime() + 86400000);
  await tx.notificationProviderBudget.update({
    where: { id: provider },
    data: {
      observedDaily: Math.max(b.observedDaily, usage.daily || 0),
      observedMonthly: Math.max(b.observedMonthly, usage.monthly || 0),
      blockedUntil: new Date(until),
    },
  });
}
export async function budgetMetrics(db, limits) {
  const rows = await db.notificationProviderBudget.findMany({
    take: 100,
    orderBy: { id: 'asc' },
  });
  return rows.map((r) => ({
    provider: r.id,
    localDaily: r.daily,
    localMonthly: r.monthly,
    observedDaily: r.observedDaily,
    observedMonthly: r.observedMonthly,
    dayStart: r.dayStart,
    monthStart: r.monthStart,
    blockedUntil: r.blockedUntil,
    alert:
      r.daily >= limits.dailySoft ||
      r.observedDaily >= limits.dailySoft ||
      r.monthly >= limits.monthlySoft ||
      r.observedMonthly >= limits.monthlySoft,
  }));
}
