import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  Role,
  type ContactDetailDto,
  type ContactDetailResponseDto,
  type MaskedContactDetailDto,
  type UUID,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { canReadContact } from '../../src/modules/contacts/access';
import { contactsRouter } from '../../src/modules/contacts/router';
import { contactHttpError } from '../../src/modules/contacts/service';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const CONTACT_ID = '44444444-4444-4444-8444-444444444444';
const OUTSIDE_ID = '55555555-5555-4555-8555-555555555555';
const OUTSIDE_GROUP_ID = '66666666-6666-4666-8666-666666666666';
const PHONE = '13812345678';
const JWT_SECRET = 'test-contact-detail-secret-at-least-32-characters';

function fullContact(id: UUID): ContactDetailDto {
  return {
    id,
    displayName: '张三',
    gender: null,
    personType: PersonType.Member,
    status: 'active',
    rowVersion: 1,
    primaryPhone: PHONE,
    phones: [{ id: CONTACT_ID, phone: PHONE, label: null, isPrimary: true }],
    privateProfile: {
      birthDate: '1990-01-01',
      email: null,
      address: 'Example address',
      addressDetail: null,
      photoKey: null,
    },
    pastoralProfile: null,
    groupIds: id === OUTSIDE_ID ? [OUTSIDE_GROUP_ID] : [GROUP_ID],
    groups: [],
  };
}

function maskedContact(id: UUID): MaskedContactDetailDto {
  const contact = fullContact(id);
  return {
    id: contact.id,
    displayName: contact.displayName,
    gender: contact.gender,
    personType: contact.personType,
    status: contact.status,
    rowVersion: contact.rowVersion,
    groupIds: contact.groupIds,
    groups: contact.groups,
    maskedPhone: '138****5678',
  };
}

const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create: () => Promise.reject(new Error('Not used')),
  get(actor: ContactActor, id: UUID): Promise<ContactDetailResponseDto> {
    const contact = fullContact(id);

    if (!canReadContact(actor, id, contact.groupIds)) {
      return Promise.reject(contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found'));
    }

    return Promise.resolve(actor.roles.includes(Role.Member) ? maskedContact(id) : contact);
  },
  update: () => Promise.reject(new Error('Not used')),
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

describe('GET /contacts/:id', () => {
  it.each([Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member])(
    'returns the role-specific DTO for %s',
    async (role) => {
      const id = role === Role.Member ? PERSON_ID : CONTACT_ID;
      const result = await app.inject({
        method: 'GET',
        url: `/contacts/${id}`,
        headers: { authorization: `Bearer ${accessToken(role)}` },
      });

      expect(result.statusCode).toBe(200);
      expect(result.headers['cache-control']).toBe('no-store');
      expect(result.json()).toEqual(role === Role.Member ? maskedContact(id) : fullContact(id));
    },
  );

  it('hides an out-of-scope contact from a group leader', async () => {
    const result = await app.inject({
      method: 'GET',
      url: `/contacts/${OUTSIDE_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
    });

    expect(result.statusCode).toBe(404);
  });

  it('hides another contact from a member', async () => {
    const result = await app.inject({
      method: 'GET',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(result.statusCode).toBe(404);
  });
});
