import { Role, type AuditListResponseDto, type AuditQueryDto } from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { LazyDatabaseAuditService } from './service';
import type { AuditService } from './types';

export interface AuditRouterOptions {
  auditService?: AuditService;
}

const isoDateSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } as const;
const auditQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    entity: { type: 'string', minLength: 1, maxLength: 160 },
    actor: { type: 'string', format: 'uuid' },
    from: isoDateSchema,
    to: isoDateSchema,
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

export const auditRouter: FastifyPluginAsync<AuditRouterOptions> = async (app, options) => {
  const ownedService = options.auditService ? null : new LazyDatabaseAuditService();
  const auditService = options.auditService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: AuditQueryDto; Reply: AuditListResponseDto }>(
    '/',
    {
      schema: { querystring: auditQuerySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return auditService.list(request.query);
    },
  );
};
