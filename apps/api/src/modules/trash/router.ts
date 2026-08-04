import {
  Role,
  type RestoreTrashItemResponseDto,
  type TrashItemDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { LazyDatabaseTrashService } from './service';
import { TRASH_ENTITIES, type TrashEntity, type TrashService } from './types';

export interface TrashRouterOptions {
  trashService?: TrashService;
}

interface TrashParams {
  entity: TrashEntity;
  id: UUID;
}

const trashParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['entity', 'id'],
  properties: {
    entity: { type: 'string', enum: TRASH_ENTITIES },
    id: { type: 'string', format: 'uuid' },
  },
} as const;

const trashManagerRoles = [Role.SuperAdmin, Role.Admin] as const;

export const trashRouter: FastifyPluginAsync<TrashRouterOptions> = async (app, options) => {
  const ownedService = options.trashService ? null : new LazyDatabaseTrashService();
  const trashService = options.trashService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Reply: TrashItemDto[] }>(
    '/',
    { preHandler: requireRole(...trashManagerRoles) },
    async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return trashService.list();
    },
  );

  app.post<{ Params: TrashParams; Reply: RestoreTrashItemResponseDto }>(
    '/:entity/:id/restore',
    {
      schema: { params: trashParamsSchema },
      preHandler: requireRole(...trashManagerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return trashService.restore(request.params.entity, request.params.id);
    },
  );

  app.delete<{ Params: TrashParams }>(
    '/:entity/:id',
    {
      schema: { params: trashParamsSchema },
      preHandler: requireRole(Role.SuperAdmin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await trashService.purge(request.params.entity, request.params.id);
      return reply.code(204).send();
    },
  );
};
