/**
 * Production migration entrypoint: applies drizzle SQL migrations from the
 * bundled ./drizzle folder using the same postgres-js driver as the app.
 * Used by the Docker entrypoint before the server starts; safe to re-run.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

import { requireEnv } from '../config/env';

const migrationsFolder = process.env.MIGRATIONS_DIR ?? './drizzle';
const client = postgres(requireEnv('DATABASE_URL'), { max: 1, onnotice: () => {} });

try {
  await migrate(drizzle(client), { migrationsFolder });
  console.log('Migrations applied successfully.');
} finally {
  await client.end();
}
