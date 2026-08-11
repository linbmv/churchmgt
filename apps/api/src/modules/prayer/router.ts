import {
  PRAYER_VISIBILITIES,
  Role,
  type CreatePrayerItemDto,
  type CreatePrayerUpdateDto,
  type UpdatePrayerItemDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { prayerActorFromRequest } from './access';
import { LazyDatabasePrayerService, prayerHttpError } from './service';
import type { PrayerItemDto, PrayerService, PrayerUpdateDto } from './types';

interface PrayerRouterOptions {
  prayerService?: PrayerService;
}

interface PrayerParams {
  id: UUID;
}

const prayerParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;
const visibilitySchema = { type: 'string', enum: [...PRAYER_VISIBILITIES] } as const;
const createPrayerItemBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    content: { type: 'string', maxLength: 10000 },
    visibility: visibilitySchema,
  },
} as const;
const updatePrayerItemBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    content: { type: 'string', maxLength: 10000 },
    visibility: visibilitySchema,
    isAnswered: { type: 'boolean' },
  },
} as const;
const createPrayerUpdateBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['content'],
  properties: {
    prayerId: { type: 'string', format: 'uuid' },
    content: { type: 'string', minLength: 1, maxLength: 10000 },
  },
} as const;
const allPrayerRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

export const prayerRouter: FastifyPluginAsync<PrayerRouterOptions> = async (app, options) => {
  const ownedService = options.prayerService ? null : new LazyDatabasePrayerService();
  const prayerService = options.prayerService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Reply: PrayerItemDto[] }>(
    '/items',
    {
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return prayerService.list(prayerActorFromRequest(request));
    },
  );

  app.post<{ Body: CreatePrayerItemDto; Reply: PrayerItemDto }>(
    '/items',
    {
      schema: { body: createPrayerItemBodySchema },
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(await prayerService.create(prayerActorFromRequest(request), request.body));
    },
  );

  app.patch<{ Body: UpdatePrayerItemDto; Params: PrayerParams; Reply: PrayerItemDto }>(
    '/items/:id',
    {
      schema: { body: updatePrayerItemBodySchema, params: prayerParamsSchema },
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return prayerService.update(prayerActorFromRequest(request), request.params.id, request.body);
    },
  );

  app.post<{ Params: PrayerParams; Reply: PrayerItemDto }>(
    '/items/:id/mark-answered',
    {
      schema: { params: prayerParamsSchema },
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return prayerService.markAnswered(prayerActorFromRequest(request), request.params.id);
    },
  );

  app.delete<{ Params: PrayerParams }>(
    '/items/:id',
    {
      schema: { params: prayerParamsSchema },
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await prayerService.remove(prayerActorFromRequest(request), request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{ Body: CreatePrayerUpdateDto; Params: PrayerParams; Reply: PrayerUpdateDto }>(
    '/items/:id/updates',
    {
      schema: { body: createPrayerUpdateBodySchema, params: prayerParamsSchema },
      preHandler: requireRole(...allPrayerRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      if (request.body.prayerId !== undefined && request.body.prayerId !== request.params.id) {
        throw prayerHttpError(
          400,
          'PRAYER_ID_MISMATCH',
          'prayerId in body must match the URL parameter',
        );
      }

      return reply
        .code(201)
        .send(
          await prayerService.addUpdate(
            prayerActorFromRequest(request),
            request.params.id,
            request.body.content,
          ),
        );
    },
  );
};
