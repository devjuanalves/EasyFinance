import { PrismaClient } from '../../../../database/generated/client/index.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { connectionOptions } from './connection.js';
export function createRuntimeClient(source = process.env) {
  return new PrismaClient({ adapter: new PrismaPg(connectionOptions(source)) });
}
export async function diagnoseRuntime(db) {
  const [r] =
    await db.$queryRaw`SELECT current_database() AS database, current_user AS role, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls, has_schema_privilege(current_user,'public','CREATE') AS schema_create, EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relowner=r.oid) AS owns_objects FROM pg_roles r WHERE rolname=current_user`;
  if (
    r.rolsuper ||
    r.rolcreatedb ||
    r.rolcreaterole ||
    r.rolreplication ||
    r.rolbypassrls ||
    r.schema_create ||
    r.owns_objects
  )
    throw new Error('Unsafe runtime database privileges.');
  return { database: r.database, role: r.role };
}
