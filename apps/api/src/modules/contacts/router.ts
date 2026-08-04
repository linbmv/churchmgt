import {
  PersonType,
  Role,
  type ContactDetailDto,
  type ContactDetailResponseDto,
  type ContactListQueryDto,
  type ContactListResponseDto,
  type ContactRevealRequestDto,
  type ContactRevealResponseDto,
  type CreateContactRequestDto,
  type UpdateContactRequestDto,
  type UUID,
} from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { contactActorFromRequest } from './access';
import { LazyDatabaseContactsService } from './service';
import type { ContactsService } from './types';

interface ContactsRouterOptions {
  contactsService?: ContactsService;
}

interface ContactParams {
  id: UUID;
}

const contactParamsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid' },
  },
} as const;

const listQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string', maxLength: 160 },
    group: { type: 'string', format: 'uuid' },
    type: { type: 'string', enum: Object.values(PersonType) },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

const nullableString = (maxLength: number) => ({
  anyOf: [{ type: 'string', maxLength }, { type: 'null' }],
});

const phoneSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['phone'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    phone: { type: 'string', minLength: 1, maxLength: 64 },
    label: nullableString(64),
    isPrimary: { type: 'boolean' },
  },
} as const;

const privateProfileSchema = {
  anyOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        birthDate: {
          anyOf: [{ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, { type: 'null' }],
        },
        email: nullableString(320),
        address: nullableString(500),
        addressDetail: nullableString(500),
        photoKey: nullableString(500),
      },
    },
    { type: 'null' },
  ],
} as const;

const pastoralProfileSchema = {
  anyOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        baptismDate: {
          anyOf: [{ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, { type: 'null' }],
        },
        salvationSummary: nullableString(5000),
        spiritualStatus: nullableString(500),
        notes: nullableString(10000),
      },
    },
    { type: 'null' },
  ],
} as const;

const contactInputProperties = {
  displayName: { type: 'string', minLength: 1, maxLength: 160 },
  gender: nullableString(64),
  personType: { type: 'string', enum: Object.values(PersonType) },
  phones: { type: 'array', maxItems: 20, items: phoneSchema },
  privateProfile: privateProfileSchema,
  pastoralProfile: pastoralProfileSchema,
  groupIds: {
    type: 'array',
    maxItems: 100,
    uniqueItems: true,
    items: { type: 'string', format: 'uuid' },
  },
} as const;

const createContactBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['displayName'],
  properties: contactInputProperties,
} as const;

const updateContactBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['row_version'],
  properties: {
    row_version: { type: 'integer', minimum: 1 },
    ...contactInputProperties,
  },
} as const;

const revealContactBodySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['field'],
  properties: {
    field: {
      type: 'string',
      enum: ['phone', 'birthDate', 'email', 'address', 'addressDetail'],
    },
    reason: { type: 'string', maxLength: 500 },
  },
} as const;

const allContactRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

export const contactsRouter: FastifyPluginAsync<ContactsRouterOptions> = async (app, options) => {
  const ownedService = options.contactsService ? null : new LazyDatabaseContactsService();
  const contactsService = options.contactsService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get<{ Querystring: ContactListQueryDto; Reply: ContactListResponseDto }>(
    '/',
    {
      schema: { querystring: listQuerySchema },
      preHandler: requireRole(...allContactRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return contactsService.list(contactActorFromRequest(request), request.query);
    },
  );

  app.post<{ Body: CreateContactRequestDto; Reply: ContactDetailDto }>(
    '/',
    {
      schema: { body: createContactBodySchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return reply
        .code(201)
        .send(await contactsService.create(contactActorFromRequest(request), request.body));
    },
  );

  app.get<{ Params: ContactParams; Reply: ContactDetailResponseDto }>(
    '/:id',
    {
      schema: { params: contactParamsSchema },
      preHandler: requireRole(...allContactRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return contactsService.get(contactActorFromRequest(request), request.params.id);
    },
  );

  app.patch<{
    Body: UpdateContactRequestDto;
    Params: ContactParams;
    Reply: ContactDetailResponseDto;
  }>(
    '/:id',
    {
      schema: { body: updateContactBodySchema, params: contactParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin, Role.GroupLeader),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return contactsService.update(
        contactActorFromRequest(request),
        request.params.id,
        request.body,
      );
    },
  );

  app.delete<{ Params: ContactParams }>(
    '/:id',
    {
      schema: { params: contactParamsSchema },
      preHandler: requireRole(Role.SuperAdmin, Role.Admin),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      await contactsService.archive(contactActorFromRequest(request), request.params.id);
      return reply.code(204).send();
    },
  );

  app.post<{
    Body: ContactRevealRequestDto;
    Params: ContactParams;
    Reply: ContactRevealResponseDto;
  }>(
    '/:id/reveal',
    {
      schema: { body: revealContactBodySchema, params: contactParamsSchema },
      preHandler: requireRole(...allContactRoles),
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return contactsService.reveal(
        contactActorFromRequest(request),
        request.params.id,
        request.body,
        request.ip,
      );
    },
  );
};
