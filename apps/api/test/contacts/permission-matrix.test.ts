import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  Role,
  type ContactDetailDto,
  type ContactDetailResponseDto,
  type ContactRevealResponseDto,
} from '@pacams/shared';
import type { InjectOptions } from 'fastify';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { contactsRouter } from '../../src/modules/contacts/router';
import type { ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const CONTACT_ID = '44444444-4444-4444-8444-444444444444';
const AUDIT_ID = '55555555-5555-4555-8555-555555555555';
const JWT_SECRET = 'test-contact-matrix-secret-at-least-32-characters';

const contact: ContactDetailDto = {
  id: CONTACT_ID,
  displayName: '张三',
  gender: null,
  personType: PersonType.Member,
  status: 'active',
  rowVersion: 1,
  primaryPhone: null,
  phones: [],
  privateProfile: null,
  pastoralProfile: null,
  groupIds: [GROUP_ID],
  groups: [],
};

function contactFor(id: string): ContactDetailResponseDto {
  return { ...contact, id };
}

const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create: () => Promise.resolve(contact),
  get: (_actor, id) => Promise.resolve(contactFor(id)),
  update: (_actor, id) => Promise.resolve(contactFor(id)),
  archive: () => Promise.resolve(),
  reveal: (_actor, id, input): Promise<ContactRevealResponseDto> =>
    Promise.resolve({
      field: input.field,
      value: null,
      audit: {
        auditEventId: AUDIT_ID,
        contactId: id,
        field: input.field,
        recordedAt: '2026-08-04T00:00:00.000Z',
      },
    }),
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(contactsRouter, { prefix: '/contacts', contactsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [
      {
        role,
        scopeType: role === Role.GroupLeader ? 'group' : null,
        scopeId: role === Role.GroupLeader ? GROUP_ID : null,
      },
    ],
    mustChangePassword: false,
  });
}

interface MatrixEndpoint {
  name: string;
  expected: Record<Role, number>;
  request: (role: Role, token: string) => InjectOptions;
}

const allAllowed: Record<Role, number> = {
  [Role.SuperAdmin]: 200,
  [Role.Admin]: 200,
  [Role.GroupLeader]: 200,
  [Role.Member]: 200,
};

const endpoints: MatrixEndpoint[] = [
  {
    name: 'GET /contacts',
    expected: allAllowed,
    request: (_role, token) => ({
      method: 'GET',
      url: '/contacts',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /contacts',
    expected: {
      [Role.SuperAdmin]: 201,
      [Role.Admin]: 201,
      [Role.GroupLeader]: 201,
      [Role.Member]: 403,
    },
    request: (_role, token) => ({
      method: 'POST',
      url: '/contacts',
      headers: { authorization: `Bearer ${token}` },
      payload: { displayName: '张三', groupIds: [GROUP_ID] },
    }),
  },
  {
    name: 'GET /contacts/:id',
    expected: allAllowed,
    request: (role, token) => ({
      method: 'GET',
      url: `/contacts/${role === Role.Member ? PERSON_ID : CONTACT_ID}`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'PATCH /contacts/:id',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 200,
      [Role.Member]: 403,
    },
    request: (_role, token) => ({
      method: 'PATCH',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { row_version: 1, displayName: '更新姓名' },
    }),
  },
  {
    name: 'DELETE /contacts/:id',
    expected: {
      [Role.SuperAdmin]: 204,
      [Role.Admin]: 204,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (_role, token) => ({
      method: 'DELETE',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /contacts/:id/reveal',
    expected: allAllowed,
    request: (role, token) => ({
      method: 'POST',
      url: `/contacts/${role === Role.Member ? PERSON_ID : CONTACT_ID}/reveal`,
      headers: { authorization: `Bearer ${token}` },
      payload: { field: 'phone' },
    }),
  },
];

describe('contacts permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(role, accessToken(role)));

        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }
});
