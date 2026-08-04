import fastifyJwt from '@fastify/jwt';
import { Role, type CreateVisitRequestDto, type VisitDto } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { visitsRouter } from '../../src/modules/visits/router';
import type { VisitActor, VisitsService } from '../../src/modules/visits/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SUBJECT_ONE_ID = '22222222-2222-4222-8222-222222222222';
const SUBJECT_TWO_ID = '33333333-3333-4333-8333-333333333333';
const WORKER_TWO_ID = '44444444-4444-4444-8444-444444444444';
const VISIT_ID = '55555555-5555-4555-8555-555555555555';
const JWT_SECRET = 'test-visit-create-secret-at-least-32-characters';

const input: CreateVisitRequestDto = {
  occurredAt: '2026-08-04',
  summary: '全家探访自由文本',
  subjectIds: [SUBJECT_ONE_ID, SUBJECT_TWO_ID],
  workerIds: [USER_ID, WORKER_TWO_ID],
  tags: ['关怀', '祷告'],
  followUp: { note: '下周再次联系', at: '2026-08-11' },
};
const visit: VisitDto = {
  id: VISIT_ID,
  occurredAt: input.occurredAt,
  summary: input.summary,
  tags: input.tags,
  followUpNote: input.followUp?.note ?? null,
  followUpAt: input.followUp?.at ?? null,
  createdBy: USER_ID,
  subjects: [
    { personId: SUBJECT_ONE_ID, displayName: '张家长' },
    { personId: SUBJECT_TWO_ID, displayName: '张家人' },
  ],
  workers: [
    { userId: USER_ID, displayName: '探访同工甲' },
    { userId: WORKER_TWO_ID, displayName: '探访同工乙' },
  ],
};
const create = vi.fn<(actor: VisitActor, body: CreateVisitRequestDto) => Promise<VisitDto>>(() =>
  Promise.resolve(visit),
);
const visitsService: VisitsService = {
  list: () => Promise.resolve([]),
  followUps: () => Promise.resolve([]),
  create,
  update: () => Promise.reject(new Error('Not used')),
  remove: () => Promise.reject(new Error('Not used')),
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(visitsRouter, { prefix: '/visits', visitsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: SUBJECT_ONE_ID,
    roles: [Role.Member],
    assignments: [],
    mustChangePassword: false,
  });
}

describe('POST /visits', () => {
  it('creates a family visit with multiple workers, tags, free text, and follow-up', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/visits',
      headers: { authorization: `Bearer ${accessToken()}` },
      payload: input,
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(visit);
    expect(create).toHaveBeenCalledWith({ userId: USER_ID, roles: [Role.Member] }, input);
  });

  it('rejects duplicate subjects before calling the service', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/visits',
      headers: { authorization: `Bearer ${accessToken()}` },
      payload: { ...input, subjectIds: [SUBJECT_ONE_ID, SUBJECT_ONE_ID] },
    });

    expect(response.statusCode).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'POST', url: '/visits', payload: input });

    expect(response.statusCode).toBe(401);
  });
});
