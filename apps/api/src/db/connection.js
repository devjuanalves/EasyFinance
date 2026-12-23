import { readFileSync } from 'node:fs';
import { disposableDatabaseUrl } from '../../../../database/scripts/safety.js';
import { integer } from '../config/hosting.js';
export function connectionOptions(source = process.env) {
  let connectionString, ssl;
  if (source.NODE_ENV !== 'production') {
    connectionString = disposableDatabaseUrl({
      ...source,
      DATABASE_URL: source.API_DATABASE_URL,
    });
  } else {
    if (
      !['staging', 'production'].includes(source.APP_ENV) ||
      source.DATABASE_RUNTIME_APPROVED !== 'yes'
    )
      throw new Error(
        'Explicit reviewed runtime database configuration required',
      );
    let url;
    try {
      url = new URL(source.API_DATABASE_URL);
    } catch {
      throw new Error('Invalid runtime database configuration');
    }
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.search ||
      url.hash ||
      !source.DATABASE_EXPECTED_HOST ||
      url.hostname !== source.DATABASE_EXPECTED_HOST ||
      !source.DATABASE_EXPECTED_NAME ||
      decodeURIComponent(url.pathname.slice(1)) !==
        source.DATABASE_EXPECTED_NAME ||
      source.PGSSLMODE === 'disable' ||
      source.NODE_TLS_REJECT_UNAUTHORIZED === '0'
    )
      throw new Error('Runtime database target/TLS configuration rejected');
    connectionString = url.toString();
    if (source.DATABASE_CA_FILE && source.DATABASE_CA_PEM)
      throw new Error('Configure one database CA source only');
    ssl = {
      rejectUnauthorized: true,
      ...(source.DATABASE_CA_PEM ? { ca: source.DATABASE_CA_PEM } : {}),
      ...(source.DATABASE_CA_FILE
        ? { ca: readFileSync(source.DATABASE_CA_FILE, 'utf8') }
        : {}),
    };
  }
  const url = new URL(connectionString);
  const password = decodeURIComponent(url.password);
  if (
    ['postgres', 'root'].includes(decodeURIComponent(url.username)) ||
    password.length < 16 ||
    /^(password|changeme|postgres|placeholder|example)/i.test(password)
  )
    throw new Error(
      'An explicit restricted role and non-default runtime password are required.',
    );
  return {
    connectionString,
    ssl,
    options: '-c timezone=UTC',
    max: integer(source.DB_POOL_MAX, 10, 1, 20, 'DB_POOL_MAX'),
    connectionTimeoutMillis: 2000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    idle_in_transaction_session_timeout: 15000,
  };
}
