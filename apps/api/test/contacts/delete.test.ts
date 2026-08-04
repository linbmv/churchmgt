import fastifyJwt from '@fastify/jwt';
import { Role, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { contactsRouter } from '../../src/modules/contacts/router';
import type { ContactActor, ContactsService } from '../../src/modules/contacts/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const CONTACT_ID = '44444444-4444-4444-8444-444444444444';
const JWT_SECRET = 'test-contact-delete-secret-at-least-32-characters';

const archive = vi.fn<(actor: ContactActor, id: UUID) => Promise<void>>(() => Promise.resolve());
const contactsService: ContactsService = {
  list: () =>
    Promise.resolve({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    }),
  create: () => Promise.reject(new Error('Not used')),
  get: () => Promise.reject(new Error('Not used')),
  update: () => Promise.reject(new Error('Not used')),
  archive,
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

describe('DELETE /contacts/:id', () => {
  it.each([Role.SuperAdmin, Role.Admin])('allows %s', async (role) => {
    const result = await app.inject({
      method: 'DELETE',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(result.statusCode).toBe(204);
    expect(result.headers['cache-control']).toBe('no-store');
    expect(archive).toHaveBeenLastCalledWith(
      expect.objectContaining({ roles: [role] }),
      CONTACT_ID,
    );
  });

  it.each([Role.GroupLeader, Role.Member])('rejects %s', async (role) => {
    const result = await app.inject({
      method: 'DELETE',
      url: `/contacts/${CONTACT_ID}`,
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(result.statusCode).toBe(403);
  });
});
