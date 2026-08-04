import {
  GroupKind,
  Role,
  type AddGroupMemberRequestDto,
  type RemoveGroupMemberRequestDto,
  type SetGroupLeaderRequestDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole, requireScope } from '../../guards';
import {
  LazyDatabaseGroupService,
  type CreateGroupInput,
  type GroupService,
  type UpdateGroupInput,
} from './service';

interface GroupsRouterOptions {
  groupService?: GroupService;
}

interface GroupParams {
  id: UUID;
}

const groupParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;

const groupProperties = {
  name: { type: 'string', minLength: 1, maxLength: 160 },
  kind: { type: 'string', enum: Object.values(GroupKind) },
  parentId: {
    anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
  },
  status: { type: 'string', enum: ['active', 'inactive'] },
} as const;

const createGroupBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'kind'],
  properties: groupProperties,
} as const;

const updateGroupBodySchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  properties: groupProperties,
} as const;

const memberBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['personId'],
  properties: {
    personId: { type: 'string', format: 'uuid' },
  },
} as const;

const groupScope = (request: { params: unknown }): UUID | null => {
  const params = request.params as Partial<GroupParams>;
  return params.id ?? null;
};

export const groupsRouter: FastifyPluginAsync<GroupsRouterOptions> = async (app, options) => {
  const ownedService = options.groupService ? null : new LazyDatabaseGroupService();
  const groupService = options.groupService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get(
    '/',
    {
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member),
    },
    async () => groupService.listTree(),
  );

  app.post<{ Body: CreateGroupInput }>(
    '/',
    {
      schema: { body: createGroupBodySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => reply.code(201).send(await groupService.create(request.body)),
  );

  app.patch<{ Body: UpdateGroupInput; Params: GroupParams }>(
    '/:id',
    {
      schema: { body: updateGroupBodySchema, params: groupParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request) => groupService.update(request.params.id, request.body),
  );

  app.delete<{ Params: GroupParams }>(
    '/:id',
    {
      schema: { params: groupParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      await groupService.remove(request.params.id);
      return reply.code(204).send();
    },
  );

  app.get<{ Params: GroupParams }>(
    '/:id/members',
    {
      schema: { params: groupParamsSchema },
      preHandler: [
        requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
        requireScope('group', groupScope),
      ],
    },
    async (request) => groupService.listMembers(request.params.id),
  );

  app.post<{ Body: AddGroupMemberRequestDto; Params: GroupParams }>(
    '/:id/members',
    {
      schema: { body: memberBodySchema, params: groupParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) =>
      reply.code(201).send(await groupService.addMember(request.params.id, request.body.personId)),
  );

  app.delete<{ Body: RemoveGroupMemberRequestDto; Params: GroupParams }>(
    '/:id/members',
    {
      schema: { body: memberBodySchema, params: groupParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request) => groupService.removeMember(request.params.id, request.body.personId),
  );

  app.put<{ Body: SetGroupLeaderRequestDto; Params: GroupParams }>(
    '/:id/leader',
    {
      schema: { body: memberBodySchema, params: groupParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request) => groupService.setLeader(request.params.id, request.body.personId),
  );
};
