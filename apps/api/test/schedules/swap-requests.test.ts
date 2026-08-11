import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { schedulesRouter } from '../../src/modules/schedules/router';
import type { SchedulesService, SwapRequestResponse } from '../../src/modules/schedules/types';

const JWT_SECRET = 'schedules-swap-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '55555555-5555-4555-8555-555555555555';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const SCHEDULE_ID = '44444444-4444-4444-8444-444444444444';
const SWAP_ID = '66666666-6666-4666-8666-666666666666';

const swap: SwapRequestResponse = {
  id: SWAP_ID,
  scheduleId: SCHEDULE_ID,
  requesterId: USER_ID,
  requesterName: '张三',
  targetId: TARGET_ID,
  targetName: '李四',
  reason: '当天出差',
  status: 'pending',
  resolvedAt: null,
  createdAt: '2026-08-01T00:00:00.000Z',
  canResolve: false,
  schedule: null,
};

const listSwapRequests = vi.fn(async () => [swap]);
const createSwapRequest = vi.fn(async () => swap);
const resolveSwapRequest = vi.fn(async () => ({
  ...swap,
  status: 'approved' as const,
  resolvedAt: '2026-08-02T00:00:00.000Z',
}));

const schedulesService: SchedulesService = {
  list: () => Promise.reject(new Error('Not used')),
  listMine: () => Promise.reject(new Error('Not used')),
  listVacancies: () => Promise.reject(new Error('Not used')),
  create: () => Promise.reject(new Error('Not used')),
  update: () => Promise.reject(new Error('Not used')),
  remove: () => Promise.reject(new Error('Not used')),
  copyPreviousWeek: () => Promise.reject(new Error('Not used')),
  listSwapRequests,
  createSwapRequest,
  resolveSwapRequest,
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(schedulesRouter, { prefix: '/schedules', schedulesService });

beforeAll(async () => app.ready());
beforeEach(() => {
  listSwapRequests.mockClear();
  createSwapRequest.mockClear();
  resolveSwapRequest.mockClear();
});
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('GET /schedules/swap-requests', () => {
  it('forwards the status filter for every role', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules/swap-requests?status=pending',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([swap]);
    expect(listSwapRequests).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] },
      { status: 'pending' },
    );
  });

  it('rejects an unknown status filter', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules/swap-requests?status=escalated',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(400);
    expect(listSwapRequests).not.toHaveBeenCalled();
  });
});

describe('POST /schedules/swap-requests', () => {
  it('creates a swap request as a member', async () => {
    const payload = { scheduleId: SCHEDULE_ID, targetId: TARGET_ID, reason: '当天出差' };
    const response = await app.inject({
      method: 'POST',
      url: '/schedules/swap-requests',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(swap);
    expect(createSwapRequest).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] },
      payload,
    );
  });

  it('requires a schedule id', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/schedules/swap-requests',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { reason: '缺少排班' },
    });

    expect(response.statusCode).toBe(400);
    expect(createSwapRequest).not.toHaveBeenCalled();
  });
});

describe('PATCH /schedules/swap-requests/:id', () => {
  it('resolves a swap request', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/schedules/swap-requests/${SWAP_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { status: 'approved' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'approved' });
    expect(resolveSwapRequest).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Admin] },
      SWAP_ID,
      { status: 'approved' },
    );
  });

  it('rejects a status outside approved/rejected', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/schedules/swap-requests/${SWAP_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { status: 'pending' },
    });

    expect(response.statusCode).toBe(400);
    expect(resolveSwapRequest).not.toHaveBeenCalled();
  });

  it('surfaces service-level permission errors', async () => {
    resolveSwapRequest.mockRejectedValueOnce(
      Object.assign(
        new Error('Only the swap target or an administrator can resolve this request'),
        {
          statusCode: 403,
          code: 'SWAP_RESOLVE_FORBIDDEN',
        },
      ),
    );

    const response = await app.inject({
      method: 'PATCH',
      url: `/schedules/swap-requests/${SWAP_ID}`,
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { status: 'rejected' },
    });

    expect(response.statusCode).toBe(403);
  });
});
