import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/db/migrate.ts', 'src/db/seed.ts'],
  clean: true,
  format: ['esm'],
  noExternal: ['@pacams/shared'],
  outDir: 'dist',
  sourcemap: true,
  target: 'node20',
});
