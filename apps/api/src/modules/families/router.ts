import {
  RelationshipType,
  Role,
  type CreateRelationshipRequestDto,
  type CreateRelationshipResponseDto,
  type DeleteRelationshipRequestDto,
  type FamilyGraphDto,
  type FamilyViewDto,
  type SpouseConflictWarningResponseDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { LazyDatabaseFamilyService, SpouseConflictError } from './service';
import type { DeleteRelationshipResponse, FamilyService } from './types';

interface FamiliesRouterOptions {
  familyService?: FamilyService;
}

interface ContactParams {
  id: UUID;
}

type RelationshipParams = ContactParams;

interface FamilyGraphQuery {
  person: UUID;
}

const contactParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;

const createRelationshipBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['subjectId', 'relatedId', 'type'],
  properties: {
    subjectId: { type: 'string', format: 'uuid' },
    relatedId: { type: 'string', format: 'uuid' },
    type: { type: 'string', enum: Object.values(RelationshipType) },
  },
} as const;

const deleteRelationshipBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['confirm'],
  properties: {
    confirm: { type: 'boolean' },
  },
} as const;

const familyGraphQuerySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['person'],
  properties: {
    person: { type: 'string', format: 'uuid' },
  },
} as const;

const allFamilyRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

export const familiesRouter: FastifyPluginAsync<FamiliesRouterOptions> = async (app, options) => {
  const ownedService = options.familyService ? null : new LazyDatabaseFamilyService();
  const familyService = options.familyService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Params: ContactParams; Reply: FamilyViewDto }>(
    '/contacts/:id/family',
    {
      schema: { params: contactParamsSchema },
      preHandler: requireRole(...allFamilyRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return familyService.getFamily(request.params.id);
    },
  );

  app.post<{
    Body: CreateRelationshipRequestDto;
    Reply: CreateRelationshipResponseDto | SpouseConflictWarningResponseDto;
  }>(
    '/relationships',
    {
      schema: { body: createRelationshipBodySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');

      try {
        return reply.code(201).send(await familyService.createRelationship(request.body));
      } catch (error) {
        if (error instanceof SpouseConflictError) {
          return reply.code(409).send(error.conflict);
        }

        throw error;
      }
    },
  );

  app.delete<{
    Body: DeleteRelationshipRequestDto;
    Params: RelationshipParams;
    Reply: DeleteRelationshipResponse;
  }>(
    '/relationships/:id',
    {
      schema: { body: deleteRelationshipBodySchema, params: contactParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return familyService.deleteRelationship(request.params.id, request.body.confirm);
    },
  );

  app.get<{ Querystring: FamilyGraphQuery; Reply: FamilyGraphDto }>(
    '/families/graph',
    {
      schema: { querystring: familyGraphQuerySchema },
      preHandler: requireRole(...allFamilyRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return familyService.getGraph(request.query.person);
    },
  );
};
