import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { schedulesRouter } from '../../src/modules/schedules/router';
import type {
  ScheduleListResponse,
  SchedulesService,
  ServiceScheduleResponse,
} from '../../src/modules/schedules/types';

const JWT_SECRET = 'schedules-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const SCHEDULE_ID = '44444444-4444-4444-8444-444444444444';

export const scheduleItem: ServiceScheduleResponse = {
  id: SCHEDULE_ID,
  date: '2026-08-09',
  serviceType: 'sunday_morning',
  position: '司琴',
  personId: PERSON_ID,
  personName: '张三',
  person: { id: PERSON_ID, displayName: '张三' },
  assignedBy: USER_ID,
  status: 'confirmed',
  notes: null,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
};

const listResponse: ScheduleListResponse = {
  items: [scheduleItem],
  positions: ['司琴'],
  slots: [{ date: '2026-08-09', serviceType: 'sunday_morning' }],
  vacancies: [],
  conflicts: [],
};

const list = vi.fn(async () => listResponse);
const listMine = vi.fn(async () => ({ items: [scheduleItem], conflicts: [] }));
const listVacancies = vi.fn(async () => [
  {
    id: SCHEDULE_ID,
    date: '2026-08-09' as const,
    serviceType: 'sunday_morning' as const,
    position: '招待',
    reason: null,
  },
]);
const create = vi.fn(async () => scheduleItem);

export function buildSchedulesService(overrides: Partial<SchedulesService> = {}): SchedulesService {
  return {
    list,
    listMine,
    listVacancies,
    create,
    update: () => Promise.reject(new Error('Not used')),
    remove: () => Promise.reject(new Error('Not used')),
    copyPreviousWeek: () => Promise.reject(new Error('Not used')),
    listSwapRequests: () => Promise.reject(new Error('Not used')),
    createSwapRequest: () => Promise.reject(new Error('Not used')),
    resolveSwapRequest: () => Promise.reject(new Error('Not used')),
    ...overrides,
  };
}

const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(schedulesRouter, {
  prefix: '/schedules',
  schedulesService: buildSchedulesService(),
});

beforeAll(async () => app.ready());
beforeEach(() => {
  list.mockClear();
  listMine.mockClear();
  listVacancies.mockClear();
  create.mockClear();
});
afterAll(async () => app.close());

function accessToken(role: Role, tokenType: 'access' | 'refresh' = 'access'): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType,
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('GET /schedules', () => {
  it('forwards the range and service type filter with the authenticated actor', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules?from=2026-08-03&to=2026-08-09&serviceType=sunday_morning',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(listResponse);
    expect(list).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] },
      { from: '2026-08-03', to: '2026-08-09', serviceType: 'sunday_morning' },
    );
  });

  it('rejects a missing range', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules?from=2026-08-03',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(400);
    expect(list).not.toHaveBeenCalled();
  });

  it('rejects an unknown service type', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules?from=2026-08-03&to=2026-08-09&serviceType=unknown',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(400);
  });

  it('requires authentication', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules?from=2026-08-03&to=2026-08-09',
    });

    expect(response.statusCode).toBe(401);
  });

  it('rejects refresh tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules?from=2026-08-03&to=2026-08-09',
      headers: { authorization: `Bearer ${accessToken(Role.Member, 'refresh')}` },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('GET /schedules/mine', () => {
  it('returns the personal schedule with conflicts', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules/mine?from=2026-08-03&to=2026-08-09',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [scheduleItem], conflicts: [] });
    expect(listMine).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] },
      { from: '2026-08-03', to: '2026-08-09' },
    );
  });
});

describe('GET /schedules/vacancies', () => {
  it('returns vacancy entries for the range', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/schedules/vacancies?from=2026-08-03&to=2026-08-09',
      headers: { authorization: `Bearer ${accessToken(Role.GroupLeader)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        id: SCHEDULE_ID,
        date: '2026-08-09',
        serviceType: 'sunday_morning',
        position: '招待',
        reason: null,
      },
    ]);
  });
});

describe('POST /schedules', () => {
  const body = {
    date: '2026-08-09',
    serviceType: 'sunday_morning',
    position: '司琴',
    personId: PERSON_ID,
  };

  it('creates a schedule as an administrator', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/schedules',
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: body,
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual(scheduleItem);
    expect(create).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Admin] },
      body,
    );
  });

  it.each([Role.GroupLeader, Role.Member])('forbids %s from creating schedules', async (role) => {
    const response = await app.inject({
      method: 'POST',
      url: '/schedules',
      headers: { authorization: `Bearer ${accessToken(role)}` },
      payload: body,
    });

    expect(response.statusCode).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects an invalid body', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/schedules',
      headers: { authorization: `Bearer ${accessToken(Role.Admin)}` },
      payload: { date: 'not-a-date', serviceType: 'sunday_morning', position: '司琴' },
    });

    expect(response.statusCode).toBe(400);
  });
});
