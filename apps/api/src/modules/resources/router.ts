import {
  ResourceLinkKind,
  ResourceType,
  Role,
  type CreateResourceRequestDto,
  type ResourceListQueryDto,
  type UpdateResourceRequestDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { resourceActorFromRequest } from './access';
import { LazyDatabaseResourcesService } from './service';
import type { ResourcesService } from './types';

interface ResourcesRouterOptions {
  resourcesService?: ResourcesService;
}

interface ResourceParams {
  id: UUID;
}

const allRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;
const adminRoles = [Role.SuperAdmin, Role.Admin] as const;
const nullableText = (maxLength: number) => ({
  type: 'string',
  maxLength,
  nullable: true,
});
const nullableDate = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  nullable: true,
} as const;
const nullableUuid = {
  type: 'string',
  format: 'uuid',
  nullable: true,
} as const;
const resourceParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: { id: { type: 'string', format: 'uuid' } },
} as const;
const linkSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'url'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    kind: { type: 'string', enum: Object.values(ResourceLinkKind) },
    url: { type: 'string', minLength: 1, maxLength: 4096 },
    label: nullableText(160),
  },
} as const;
const resourceProperties = {
  title: { type: 'string', minLength: 1, maxLength: 300 },
  resourceType: { type: 'string', enum: Object.values(ResourceType) },
  speakerAuthor: nullableText(300),
  resourceDate: nullableDate,
  scripture: nullableText(1000),
  summary: nullableText(10000),
  tags: {
    type: 'array',
    maxItems: 100,
    items: { type: 'string', minLength: 1, maxLength: 100 },
  },
  visibility: { type: 'string', enum: ['all', 'workers'] },
  meetingId: nullableUuid,
  links: { type: 'array', maxItems: 100, items: linkSchema },
} as const;
const createResourceBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'resourceType'],
  properties: resourceProperties,
} as const;
const updateResourceBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: resourceProperties,
} as const;
const resourceListQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 300 },
    type: { type: 'string', enum: Object.values(ResourceType) },
    speaker: { type: 'string', maxLength: 300 },
    scripture: { type: 'string', maxLength: 1000 },
    tag: { type: 'string', maxLength: 100 },
    from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    visibility: { type: 'string', enum: ['all', 'workers'] },
    meeting: { type: 'string', format: 'uuid' },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

export const resourcesRouter: FastifyPluginAsync<ResourcesRouterOptions> = async (app, options) => {
  const ownedService = options.resourcesService ? null : new LazyDatabaseResourcesService();
  const resourcesService = options.resourcesService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: ResourceListQueryDto }>(
    '/',
    {
      schema: { querystring: resourceListQuerySchema },
      preHandler: requireRole(...allRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return resourcesService.list(resourceActorFromRequest(request), request.query);
    },
  );

  app.get('/links/broken', { preHandler: requireRole(...adminRoles) }, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return resourcesService.listBrokenReports();
  });

  app.post<{ Params: ResourceParams }>(
    '/links/:id/report-broken',
    {
      schema: { params: resourceParamsSchema },
      preHandler: requireRole(...allRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return resourcesService.reportBroken(resourceActorFromRequest(request), request.params.id);
    },
  );

  app.post<{ Body: CreateResourceRequestDto }>(
    '/',
    {
      schema: { body: createResourceBodySchema },
      preHandler: requireRole(...adminRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply.code(201).send(await resourcesService.create(request.body));
    },
  );

  app.get<{ Params: ResourceParams }>(
    '/:id',
    {
      schema: { params: resourceParamsSchema },
      preHandler: requireRole(...allRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return resourcesService.get(resourceActorFromRequest(request), request.params.id);
    },
  );

  app.patch<{ Body: UpdateResourceRequestDto; Params: ResourceParams }>(
    '/:id',
    {
      schema: { body: updateResourceBodySchema, params: resourceParamsSchema },
      preHandler: requireRole(...adminRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return resourcesService.update(request.params.id, request.body);
    },
  );

  app.delete<{ Params: ResourceParams }>(
    '/:id',
    {
      schema: { params: resourceParamsSchema },
      preHandler: requireRole(...adminRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await resourcesService.remove(request.params.id);
      return reply.code(204).send();
    },
  );
};
