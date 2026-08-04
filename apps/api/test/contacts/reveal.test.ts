import fastifyJwt from '@fastify/jwt';
import {
  Role,
  type ContactRevealRequestDto,
  type ContactRevealResponseDto,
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
const AUDIT_ID = '77777777-7777-4777-8777-777777777777';
const JWT_SECRET = 'test-contact-reveal-secret-at-least-32-characters';

const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create: () => Promise.reject(new Error('Not used')),
  get: () => Promise.reject(new Error('Not used')),
  update: () => Promise.reject(new Error('Not used')),
  archive: () => Promise.reject(new Error('Not used')),
  reveal(
    actor: ContactActor,
    id: UUID,
    input: ContactRevealRequestDto,
  ): Promise<ContactRevealResponseDto> {
    const groupIds = id === OUTSIDE_ID ? [OUTSIDE_GROUP_ID] : [GROUP_ID];

    if (!canReadContact(actor, id, groupIds)) {
      return Promise.reject(contactHttpError(404, 'CONTACT_NOT_FOUND', 'Contact not found'));
    }

    return Promise.resolve({
      field: input.field,
      value: '13812345678',
      audit: {
        auditEventId: AUDIT_ID,
        contactId: id,
        field: input.field,
        recordedAt: '2026-08-04T00:00:00.000Z',
      },
    });
  },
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

describe('POST /contacts/:id/reveal', () => {
  it.each(Object.values(Role))('allows an in-scope reveal for %s', async (role) => {
    const id = role === Role.Member ? PERSON_ID : CONTACT_ID;
    const result = await app.inject({
      method: 'POST',
      url: `/contacts/${id}/reveal`,
      headers: { authorization: `Bearer ${accessToken(role)}` },
      payload: { field: 'phone', reason: 'Contact follow-up' },
    });

    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.json()).toEqual({
      field: 'phone',
      value: '13812345678',
      audit: {
        auditEventId: AUDIT_ID,
        contactId: id,
        field: 'phone',
        recordedAt: '2026-08-04T00:00:00.000Z',
      },
    });
  });

  it('hides an out-of-scope contact from a group leader', async () => {
    const result = await app.inject({
      method: 'POST',
      url: `/contacts/${OUTSIDE_ID}/reveal`,
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
      payload: { field: 'address' },
    });

    expect(result.statusCode).toBe(404);
  });

  it('hides another contact from a member', async () => {
    const result = await app.inject({
      method: 'POST',
      url: `/contacts/${CONTACT_ID}/reveal`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { field: 'birthDate' },
    });

    expect(result.statusCode).toBe(404);
  });
});
