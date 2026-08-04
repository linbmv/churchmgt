import fastifyJwt from '@fastify/jwt';
import { Role, type UUID, type VisitDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { canManageVisit } from '../../src/modules/visits/access';
import { visitsRouter } from '../../src/modules/visits/router';
import { markVisitDeleted } from '../../src/modules/visits/service';
import type { UpdateVisitRequest, VisitActor, VisitsService } from '../../src/modules/visits/types';

const CREATOR_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '33333333-3333-4333-8333-333333333333';
const VISIT_ID = '44444444-4444-4444-8444-444444444444';
const JWT_SECRET = 'test-visit-mutation-secret-at-least-32-characters';

const visit: VisitDto = {
  id: VISIT_ID,
  occurredAt: '2026-08-05',
  summary: '更新后的探访记录',
  tags: ['祷告'],
  followUpNote: null,
  followUpAt: null,
  createdBy: CREATOR_ID,
  subjects: [{ personId: PERSON_ID, displayName: '被访者' }],
  workers: [{ userId: CREATOR_ID, displayName: '创建者' }],
};
const update = vi.fn<(actor: VisitActor, id: UUID, input: UpdateVisitRequest) => Promise<VisitDto>>(
  () => Promise.resolve(visit),
);
const remove = vi.fn<(actor: VisitActor, id: UUID) => Promise<void>>(() => Promise.resolve());
const visitsService: VisitsService = {
  list: () => Promise.resolve([]),
  followUps: () => Promise.resolve([]),
  create: () => Promise.reject(new Error('Not used')),
  update,
  remove,
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(visitsRouter, { prefix: '/visits', visitsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(userId: UUID, role: Role): string {
  return app.jwt.sign({
    sub: userId,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [],
    mustChangePassword: false,
  });
}

describe('PATCH /visits/:id', () => {
  it('allows an authenticated creator to update visit fields', async () => {
    const payload: UpdateVisitRequest = {
      occurredAt: '2026-08-05',
      summary: '更新后的探访记录',
      tags: ['祷告'],
      followUp: null,
    };
    const response = await app.inject({
      method: 'PATCH',
      url: `/visits/${VISIT_ID}`,
      headers: { authorization: `Bearer ${accessToken(CREATOR_ID, Role.Member)}` },
      payload,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(visit);
    expect(update).toHaveBeenCalledWith(
      { userId: CREATOR_ID, roles: [Role.Member] },
      VISIT_ID,
      payload,
    );
  });

  it('rejects an empty update', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/visits/${VISIT_ID}`,
      headers: { authorization: `Bearer ${accessToken(CREATOR_ID, Role.Member)}` },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('DELETE /visits/:id', () => {
  it('soft-deletes a visit through the service', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/visits/${VISIT_ID}`,
      headers: { authorization: `Bearer ${accessToken(CREATOR_ID, Role.GroupLeader)}` },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(remove).toHaveBeenCalledWith(
      { userId: CREATOR_ID, roles: [Role.GroupLeader] },
      VISIT_ID,
    );
  });

  it('marks deletion without discarding existing data', () => {
    expect(markVisitDeleted(['关怀', '祷告'])).toEqual(['关怀', '祷告', '__pacams:deleted__']);
  });
});

describe('visit mutation authorization', () => {
  it.each([Role.Member, Role.GroupLeader])('allows a %s creator', (role) => {
    expect(canManageVisit({ userId: CREATOR_ID, roles: [role] }, CREATOR_ID)).toBe(true);
  });

  it.each([Role.SuperAdmin, Role.Admin])('allows %s for another creator', (role) => {
    expect(canManageVisit({ userId: OTHER_USER_ID, roles: [role] }, CREATOR_ID)).toBe(true);
  });

  it.each([Role.Member, Role.GroupLeader])('denies another %s', (role) => {
    expect(canManageVisit({ userId: OTHER_USER_ID, roles: [role] }, CREATOR_ID)).toBe(false);
  });
});
