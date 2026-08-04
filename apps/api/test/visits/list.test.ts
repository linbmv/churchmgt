import fastifyJwt from '@fastify/jwt';
import { Role, type VisitDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { visitsRouter } from '../../src/modules/visits/router';
import type { VisitActor, VisitListQuery, VisitsService } from '../../src/modules/visits/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const VISIT_ID = '44444444-4444-4444-8444-444444444444';
const JWT_SECRET = 'test-visit-list-secret-that-is-at-least-32-characters';

const visibleVisit: VisitDto = {
  id: VISIT_ID,
  occurredAt: '2026-08-04',
  summary: '可见探访',
  tags: ['关怀'],
  followUpNote: null,
  followUpAt: null,
  createdBy: USER_ID,
  subjects: [{ personId: PERSON_ID, displayName: '被访者' }],
  workers: [{ userId: USER_ID, displayName: '当前探访人' }],
};
const list = vi.fn<(actor: VisitActor, query: VisitListQuery) => Promise<VisitDto[]>>(() =>
  Promise.resolve([visibleVisit]),
);
const visitsService: VisitsService = {
  list,
  followUps: () => Promise.resolve([]),
  create: () => Promise.reject(new Error('Not used')),
  update: () => Promise.reject(new Error('Not used')),
  remove: () => Promise.reject(new Error('Not used')),
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(visitsRouter, { prefix: '/visits', visitsService });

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

describe('GET /visits', () => {
  it('forwards person and inclusive date filters with the authenticated actor', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/visits?person=${PERSON_ID}&from=2026-08-01&to=2026-08-31`,
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([visibleVisit]);
    expect(list).toHaveBeenCalledWith(
      { userId: USER_ID, roles: [Role.GroupLeader] },
      { person: PERSON_ID, from: '2026-08-01', to: '2026-08-31' },
    );
  });

  it('rejects an invalid person filter', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/visits?person=not-a-uuid',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(400);
    expect(list).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/visits' });

    expect(response.statusCode).toBe(401);
  });
});
