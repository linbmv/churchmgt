import fastifyJwt from '@fastify/jwt';
import { Role, type UUID } from '@pacams/shared';
import type { InjectOptions } from 'fastify';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { isTrashRestorable, trashPurgeAt } from '../../src/modules/trash/service';
import { trashRouter } from '../../src/modules/trash/router';
import type { TrashEntity, TrashService } from '../../src/modules/trash/types';

const JWT_SECRET = 'trash-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-08-04T12:00:00.000Z');

const list = vi.fn(async () => []);
const restore = vi.fn(async (entity: TrashEntity, id: UUID) => ({
  id,
  entity,
  entityId: id,
  restoredAt: NOW.toISOString(),
}));
const purge = vi.fn(async () => undefined);
const trashService: TrashService = { list, restore, purge };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(trashRouter, { prefix: '/trash', trashService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function token(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

function authorized(role: Role): { authorization: string } {
  return { authorization: `Bearer ${token(role)}` };
}

interface MatrixEndpoint {
  name: string;
  expected: Record<Role, number>;
  request: (role: Role) => InjectOptions;
}

const endpoints: MatrixEndpoint[] = [
  {
    name: 'GET /trash',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (role) => ({ method: 'GET', url: '/trash', headers: authorized(role) }),
  },
  {
    name: 'POST /trash/:entity/:id/restore',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (role) => ({
      method: 'POST',
      url: `/trash/people/${ITEM_ID}/restore`,
      headers: authorized(role),
    }),
  },
  {
    name: 'DELETE /trash/:entity/:id',
    expected: {
      [Role.SuperAdmin]: 204,
      [Role.Admin]: 403,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (role) => ({
      method: 'DELETE',
      url: `/trash/meetings/${ITEM_ID}`,
      headers: authorized(role),
    }),
  },
];

describe('trash permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(role));
        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }

  it('rejects unsupported trash entities', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/trash/resources/${ITEM_ID}/restore`,
      headers: authorized(Role.SuperAdmin),
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('trash retention', () => {
  const archivedAt = new Date('2026-07-05T12:00:00.000Z');

  it('allows restore through the exact 30-day boundary', () => {
    expect(trashPurgeAt(archivedAt)).toEqual(NOW);
    expect(isTrashRestorable(archivedAt, NOW)).toBe(true);
  });

  it('expires restore after 30 days', () => {
    expect(isTrashRestorable(archivedAt, new Date(NOW.getTime() + 1))).toBe(false);
  });
});
