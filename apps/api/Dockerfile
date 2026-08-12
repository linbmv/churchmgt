# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter api build
# Self-contained production bundle (prod node_modules only) at /prod/api
RUN pnpm --filter api deploy --prod --legacy /prod/api

FROM node:22-alpine
ENV NODE_ENV=production
RUN apk add --no-cache curl postgresql16-client && addgroup -S pacams && adduser -S pacams -G pacams
WORKDIR /app
COPY --from=builder --chown=pacams:pacams /prod/api/node_modules ./node_modules
COPY --from=builder --chown=pacams:pacams /prod/api/package.json ./package.json
COPY --from=builder --chown=pacams:pacams /repo/apps/api/dist ./dist
COPY --from=builder --chown=pacams:pacams /repo/apps/api/drizzle ./drizzle
COPY --chown=pacams:pacams apps/api/docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh
USER pacams
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT:-3000}/health || exit 1
CMD ["./docker-entrypoint.sh"]
