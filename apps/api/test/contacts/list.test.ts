import fastifyJwt from '@fastify/jwt';
import { Role, type ContactListQueryDto, type ContactListResponseDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { contactsRouter } from '../../src/modules/contacts/router';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const JWT_SECRET = 'test-contact-secret-that-is-at-least-32-characters';

const response: ContactListResponseDto = {
  items: [],
  pagination: { page: 2, pageSize: 25, total: 0, totalPages: 0 },
};
const list = vi.fn<
  (actor: ContactActor, query: ContactListQueryDto) => Promise<ContactListResponseDto>
>(() => Promise.resolve(response));
const contactsService: ContactsService = {
  list,
  create: () => Promise.reject(new Error('Not used')),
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

describe('GET /contacts', () => {
  it.each(Object.values(Role))(
    'allows %s and forwards pagination, search, and filters',
    async (role) => {
      const result = await app.inject({
        method: 'GET',
        url: `/contacts?q=zhang&group=${GROUP_ID}&type=member&page=2&pageSize=25`,
        headers: { authorization: `Bearer ${accessToken(role)}` },
      });

      expect(result.statusCode).toBe(200);
      expect(result.headers['cache-control']).toBe('no-store');
      expect(result.json()).toEqual(response);
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ personId: PERSON_ID, roles: [role] }),
        {
          q: 'zhang',
          group: GROUP_ID,
          type: 'member',
          page: 2,
          pageSize: 25,
        },
      );
    },
  );

  it('rejects an unauthenticated request', async () => {
    const result = await app.inject({ method: 'GET', url: '/contacts' });

    expect(result.statusCode).toBe(401);
  });
});
