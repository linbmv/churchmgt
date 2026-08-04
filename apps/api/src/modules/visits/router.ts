import {
  Role,
  type CreateVisitRequestDto,
  type UUID,
  type VisitDto,
  type VisitFollowUpListItemDto,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { visitActorFromRequest } from './access';
import { LazyDatabaseVisitsService } from './service';
import type { UpdateVisitRequest, VisitListQuery, VisitsService } from './types';

interface VisitsRouterOptions {
  visitsService?: VisitsService;
}

interface VisitParams {
  id: UUID;
}

const isoDateSchema = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } as const;
const uuidArraySchema = {
  type: 'array',
  minItems: 1,
  maxItems: 100,
  uniqueItems: true,
  items: { type: 'string', format: 'uuid' },
} as const;
const followUpSchema = {
  anyOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['note', 'at'],
      properties: {
        note: { type: 'string', minLength: 1, maxLength: 5000 },
        at: { anyOf: [isoDateSchema, { type: 'null' }] },
      },
    },
    { type: 'null' },
  ],
} as const;
const createVisitBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['occurredAt', 'summary', 'subjectIds', 'workerIds', 'tags'],
  properties: {
    occurredAt: isoDateSchema,
    summary: { type: 'string', minLength: 1, maxLength: 10000 },
    subjectIds: uuidArraySchema,
    workerIds: uuidArraySchema,
    tags: {
      type: 'array',
      maxItems: 100,
      uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 160 },
    },
    followUp: followUpSchema,
  },
} as const;
const listVisitQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    person: { type: 'string', format: 'uuid' },
    from: isoDateSchema,
    to: isoDateSchema,
  },
} as const;
const visitParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;
const updateVisitBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: createVisitBodySchema.properties,
} as const;
const allVisitRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

export const visitsRouter: FastifyPluginAsync<VisitsRouterOptions> = async (app, options) => {
  const ownedService = options.visitsService ? null : new LazyDatabaseVisitsService();
  const visitsService = options.visitsService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: VisitListQuery; Reply: VisitDto[] }>(
    '/',
    {
      schema: { querystring: listVisitQuerySchema },
      preHandler: requireRole(...allVisitRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return visitsService.list(visitActorFromRequest(request), request.query);
    },
  );

  app.get<{ Reply: VisitFollowUpListItemDto[] }>(
    '/follow-ups',
    {
      preHandler: requireRole(...allVisitRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return visitsService.followUps(visitActorFromRequest(request));
    },
  );

  app.post<{ Body: CreateVisitRequestDto; Reply: VisitDto }>(
    '/',
    {
      schema: { body: createVisitBodySchema },
      preHandler: requireRole(...allVisitRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(await visitsService.create(visitActorFromRequest(request), request.body));
    },
  );

  app.patch<{ Body: UpdateVisitRequest; Params: VisitParams; Reply: VisitDto }>(
    '/:id',
    {
      schema: { body: updateVisitBodySchema, params: visitParamsSchema },
      preHandler: requireRole(...allVisitRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return visitsService.update(visitActorFromRequest(request), request.params.id, request.body);
    },
  );

  app.delete<{ Params: VisitParams }>(
    '/:id',
    {
      schema: { params: visitParamsSchema },
      preHandler: requireRole(...allVisitRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await visitsService.remove(visitActorFromRequest(request), request.params.id);
      return reply.code(204).send();
    },
  );
};
