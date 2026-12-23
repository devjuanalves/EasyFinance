// Operator-configured endpoint only. No database errors, recipients or secrets in body.
export async function backupAlert(source, event, fetcher = fetch) {
  if (!['backup_failed', 'backup_remote_verified'].includes(event))
    throw new Error('Invalid event');
  const url = new URL(source.BACKUP_ALERT_URL);
  if (
    source.BACKUP_ALERTS_APPROVED !== 'yes' ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    !source.BACKUP_ALERT_TOKEN
  )
    throw new Error('Alert receiver not approved');
  const r = await fetcher(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${source.BACKUP_ALERT_TOKEN}`,
    },
    body: JSON.stringify({
      event,
      service: 'easyfinance-beta-backup',
      timestamp: new Date().toISOString(),
    }),
  });
  if (!r.ok) throw new Error('Alert delivery not acknowledged');
}
