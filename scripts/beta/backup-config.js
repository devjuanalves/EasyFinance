export function backupConfig(s) {
  const url = new URL(s.BACKUP_DATABASE_URL);
  const alert = new URL(s.BACKUP_ALERT_URL);
  if (
    s.BETA_BACKUP_APPROVED !== 'yes' ||
    s.NODE_ENV !== 'production' ||
    s.RAILWAY_PROJECT_ID !== 'e6809df6-5ac8-4345-9324-947335b12527' ||
    s.RAILWAY_ENVIRONMENT_ID !== '19104a2b-6bac-451f-a5da-94f6ea526430' ||
    !s.BACKUP_SERVICE_ID ||
    s.RAILWAY_SERVICE_ID !== s.BACKUP_SERVICE_ID ||
    [
      '2923bc31-8972-4e80-a0d1-0244563d3b29',
      '28250690-93ed-4528-90a9-aaa138dfbeb1',
      '8a214d43-579f-4243-bb0e-58476adfc66a',
    ].includes(s.BACKUP_SERVICE_ID) ||
    url.protocol !== 'postgresql:' ||
    url.hostname !== 'easyfinance-postgres.railway.internal' ||
    url.pathname !== '/easyfinance_beta' ||
    url.username !== 'easyfinance_beta_backup' ||
    (url.port && url.port !== '5432') ||
    url.search ||
    url.hash ||
    !s.DATABASE_CA_PEM ||
    !/^[a-f0-9]{32}$/.test(s.R2_ACCOUNT_ID || '') ||
    !/^[a-z0-9][a-z0-9-]{2,62}$/.test(s.R2_BUCKET || '') ||
    !/^[a-z0-9-]{1,32}$/.test(s.BACKUP_KEY_ID || '') ||
    !/^[a-f0-9]{64}$/.test(s.BACKUP_KEY_HEX || '') ||
    new Set(s.BACKUP_KEY_HEX).size < 8 ||
    !s.R2_ACCESS_KEY_ID ||
    !s.R2_SECRET_ACCESS_KEY ||
    s.BACKUP_ALERTS_APPROVED !== 'yes' ||
    !s.BACKUP_ALERT_TOKEN ||
    alert.protocol !== 'https:' ||
    alert.username ||
    alert.password ||
    alert.hash
  )
    throw new Error('Backup configuration not approved');
  return {
    url,
    endpoint: `https://${s.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    bucket: s.R2_BUCKET,
    prefix: `beta/${s.BACKUP_KEY_ID}/daily/`,
  };
}
