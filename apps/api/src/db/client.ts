import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { requireEnv } from '../config/env';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export function createDatabase(databaseUrl = requireEnv('DATABASE_URL')): {
  db: Database;
  close: () => Promise<void>;
} {
  const client = postgres(databaseUrl, { prepare: false });

  return {
    db: drizzle(client, { schema }),
    close: async () => client.end(),
  };
}
