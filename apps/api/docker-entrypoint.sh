#!/bin/sh
# Apply migrations, ensure the initial super admin exists (idempotent), then serve.
set -e

echo "[entrypoint] applying database migrations..."
node dist/db/migrate.js

echo "[entrypoint] running idempotent seed (initial super admin)..."
node dist/db/seed.js

echo "[entrypoint] starting API server..."
exec node dist/server.js
