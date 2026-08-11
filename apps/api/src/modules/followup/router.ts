import {
  FOLLOWUP_STAGES,
  Role,
  type FollowupStage,
  type UpdateFollowupStageDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { followupActorFromRequest } from './access';
import { LazyDatabaseFollowupService } from './service';
import type {
  FollowupBoardDto,
  FollowupBoardQuery,
  FollowupService,
  OverdueFollowupListDto,
} from './types';

interface FollowupRouterOptions {
  followupService?: FollowupService;
}

interface FollowupStageParams {
  personId: UUID;
}

const boardQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    groupId: { type: 'string', format: 'uuid' },
  },
} as const;
const stageParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['personId'],
  properties: {
    personId: { type: 'string', format: 'uuid' },
  },
} as const;
const updateStageBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['stage'],
  properties: {
    stage: { type: 'string', enum: [...FOLLOWUP_STAGES] as FollowupStage[] },
  },
} as const;
const readRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;
const manageRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader] as const;

export const followupRouter: FastifyPluginAsync<FollowupRouterOptions> = async (app, options) => {
  const ownedService = options.followupService ? null : new LazyDatabaseFollowupService();
  const followupService = options.followupService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: FollowupBoardQuery; Reply: FollowupBoardDto }>(
    '/board',
    {
      schema: { querystring: boardQuerySchema },
      preHandler: requireRole(...readRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return followupService.board(followupActorFromRequest(request), request.query);
    },
  );

  app.get<{ Reply: OverdueFollowupListDto }>(
    '/overdue',
    {
      preHandler: requireRole(...readRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return followupService.overdue(followupActorFromRequest(request));
    },
  );

  app.patch<{ Params: FollowupStageParams; Body: UpdateFollowupStageDto }>(
    '/:personId/stage',
    {
      schema: { params: stageParamsSchema, body: updateStageBodySchema },
      preHandler: requireRole(...manageRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await followupService.updateStage(
        followupActorFromRequest(request),
        request.params.personId,
        request.body.stage,
      );
      return reply.code(204).send();
    },
  );
};
