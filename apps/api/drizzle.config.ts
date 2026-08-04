import { defineConfig } from 'drizzle-kit';

import { requireEnv } from './src/config/env';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: {
    url: requireEnv('DATABASE_URL'),
  },
  strict: true,
  verbose: true,
});
