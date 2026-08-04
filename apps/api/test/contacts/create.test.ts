import fastifyJwt from '@fastify/jwt';
import {
  PersonType,
  Role,
  type ContactDetailDto,
  type CreateContactRequestDto,
} from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { canCreateContact } from '../../src/modules/contacts/access';
import { contactsRouter } from '../../src/modules/contacts/router';
import { contactHttpError } from '../../src/modules/contacts/service';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const CONTACT_ID = '44444444-4444-4444-8444-444444444444';
const OUTSIDE_GROUP_ID = '55555555-5555-4555-8555-555555555555';
const JWT_SECRET = 'test-contact-create-secret-at-least-32-characters';

const createdContact: ContactDetailDto = {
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
  groups: [{ id: GROUP_ID, name: '第一小组' }],
};
const create = vi.fn<
  (actor: ContactActor, input: CreateContactRequestDto) => Promise<ContactDetailDto>
>((actor, input) =>
  canCreateContact(actor, input.groupIds ?? [])
    ? Promise.resolve(createdContact)
    : Promise.reject(
        contactHttpError(
          403,
          'CONTACT_CREATE_FORBIDDEN',
          'Contact cannot be created in these groups',
        ),
      ),
);
const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create,
  get: () => Promise.reject(new Error('Not used')),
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

describe('POST /contacts', () => {
  it.each([Role.SuperAdmin, Role.Admin, Role.GroupLeader])('allows %s', async (role) => {
    const result = await app.inject({
      method: 'POST',
      url: '/contacts',
      headers: { authorization: `Bearer ${accessToken(role)}` },
      payload: { displayName: '张三', groupIds: [GROUP_ID] },
    });

    expect(result.statusCode).toBe(201);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.json()).toEqual(createdContact);
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ roles: [role] }), {
      displayName: '张三',
      groupIds: [GROUP_ID],
    });
  });

  it('rejects a member', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/contacts',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { displayName: '张三', groupIds: [GROUP_ID] },
    });

    expect(result.statusCode).toBe(403);
    expect(create).not.toHaveBeenCalledWith(
      expect.objectContaining({ roles: [Role.Member] }),
      expect.anything(),
    );
  });

  it('rejects a group leader creating outside their group', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/contacts',
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
      payload: { displayName: '张三', groupIds: [OUTSIDE_GROUP_ID] },
    });

    expect(result.statusCode).toBe(403);
    expect(result.json().code).toBe('CONTACT_CREATE_FORBIDDEN');
  });
});
