import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  Role,
  type ContactDetailDto,
  type ContactDetailResponseDto,
  type UpdateContactRequestDto,
  type UUID,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { canUpdateContact } from '../../src/modules/contacts/access';
import { contactsRouter } from '../../src/modules/contacts/router';
import { contactHttpError } from '../../src/modules/contacts/service';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const CONTACT_ID = '44444444-4444-4444-8444-444444444444';
const OUTSIDE_ID = '55555555-5555-4555-8555-555555555555';
const OUTSIDE_GROUP_ID = '66666666-6666-4666-8666-666666666666';
const JWT_SECRET = 'test-contact-update-secret-at-least-32-characters';

function updatedContact(id: UUID): ContactDetailDto {
  return {
    id,
    displayName: '更新姓名',
    gender: null,
    personType: PersonType.Member,
    status: 'active',
    rowVersion: 2,
    primaryPhone: null,
    phones: [],
    privateProfile: null,
    pastoralProfile: null,
    groupIds: id === OUTSIDE_ID ? [OUTSIDE_GROUP_ID] : [GROUP_ID],
    groups: [],
  };
}

const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create: () => Promise.reject(new Error('Not used')),
  get: () => Promise.reject(new Error('Not used')),
  update(
    actor: ContactActor,
    id: UUID,
    input: UpdateContactRequestDto,
  ): Promise<ContactDetailResponseDto> {
    const contact = updatedContact(id);

    if (!canUpdateContact(actor, contact.groupIds)) {
      return Promise.reject(contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found'));
    }

    if (input.row_version !== 1) {
      return Promise.reject(
        contactHttpError(409, 'ROW_VERSION_CONFLICT', 'Contact was updated by another request'),
      );
    }

    return Promise.resolve(contact);
  },
  archive: () => Promise.reject(new Error('Not used')),
  reveal: () => Promise.reject(new Error('Not used')),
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

describe('PATCH /contacts/:id', () => {
  it.each([Role.SuperAdmin, Role.Admin, Role.GroupLeader])('allows %s', async (role) => {
    const result = await app.inject({
      method: 'PATCH',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${accessToken(role)}` },
      payload: { row_version: 1, displayName: '更新姓名' },
    });

    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.json()).toEqual(updatedContact(CONTACT_ID));
  });

  it('rejects a member', async () => {
    const result = await app.inject({
      method: 'PATCH',
      url: `/contacts/${PERSON_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { row_version: 1, displayName: '更新姓名' },
    });

    expect(result.statusCode).toBe(403);
  });

  it('returns 409 when row_version is stale', async () => {
    const result = await app.inject({
      method: 'PATCH',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { row_version: 2, displayName: '更新姓名' },
    });

    expect(result.statusCode).toBe(409);
    expect(result.json().code).toBe('ROW_VERSION_CONFLICT');
  });

  it('hides an out-of-scope contact from a group leader', async () => {
    const result = await app.inject({
      method: 'PATCH',
      url: `/contacts/${OUTSIDE_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
      payload: { row_version: 1, displayName: '更新姓名' },
    });

    expect(result.statusCode).toBe(404);
  });
});
