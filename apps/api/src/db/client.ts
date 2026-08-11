import { AsyncLocalStorage } from 'node:async_hooks';

import { sql } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { requireEnv } from '../config/env';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export interface RlsRoleAssignment {
  role: string;
  scopeType: string | null;
  scopeId: string | null;
}

export interface RlsRequestContext {
  assignments: readonly RlsRoleAssignment[];
  authFlow: boolean;
  personId: string | null;
  roles: readonly string[];
  userId: string | null;
}

export interface CreateDatabaseOptions {
  allowUnscoped?: boolean;
  appRole?: string;
}

export interface DatabaseConnection {
  close: () => Promise<void>;
  db: Database;
  withRlsContext: <T>(context: RlsRequestContext, operation: () => Promise<T>) => Promise<T>;
}

const requestDatabase = new AsyncLocalStorage<Database>();

function validateRoleName(role: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(role)) {
    throw new Error('DATABASE_APP_ROLE must be a valid PostgreSQL identifier');
  }

  return role;
}

function contextualDatabase(database: Database, allowUnscoped: boolean): Database {
  return new Proxy(database, {
    get(target, property) {
      const activeDatabase = requestDatabase.getStore();

      if (!activeDatabase && !allowUnscoped) {
        throw new Error('Database access requires an RLS request context');
      }

      const source = activeDatabase ?? target;
      const value = Reflect.get(source, property, source);
      return typeof value === 'function' ? value.bind(source) : value;
    },
  });
}

export function createDatabase(
  databaseUrl = requireEnv('DATABASE_URL'),
  options: CreateDatabaseOptions = {},
): DatabaseConnection {
  const client = postgres(databaseUrl, { prepare: false });
  const rawDatabase = drizzle(client, { schema });
  const appRole = validateRoleName(
    options.appRole ?? process.env.DATABASE_APP_ROLE ?? 'pacams_app',
  );

  return {
    db: contextualDatabase(rawDatabase, options.allowUnscoped ?? false),
    close: async () => client.end(),
    withRlsContext: async <T>(
      context: RlsRequestContext,
      operation: () => Promise<T>,
    ): Promise<T> =>
      rawDatabase.transaction(async (transaction) => {
        await transaction.execute(sql.raw(`set local role "${appRole}"`));
        await transaction.execute(sql`
          select
            set_config('app.user_id', ${context.userId ?? ''}, true),
            set_config('app.person_id', ${context.personId ?? ''}, true),
            set_config('app.roles', ${JSON.stringify(context.roles)}, true),
            set_config('app.assignments', ${JSON.stringify(context.assignments)}, true),
            set_config('app.auth_flow', ${context.authFlow ? 'true' : 'false'}, true)
        `);

        return requestDatabase.run(transaction as unknown as Database, operation);
      }),
  };
}
