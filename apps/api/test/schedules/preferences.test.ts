import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { notificationPreferencesRouter } from '../../src/modules/schedules/router';
import type {
  NotificationPreferencesService,
  ScheduleActor,
} from '../../src/modules/schedules/types';

const JWT_SECRET = 'schedules-prefs-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';

const preferences = { emailEnabled: true, scheduleReminderDays: 2, updatedAt: null };
const get = vi.fn(async () => preferences);
const update = vi.fn(async (_actor: ScheduleActor, input: object) => ({
  ...preferences,
  ...input,
  updatedAt: '2026-08-11T00:00:00.000Z',
}));
const preferencesService: NotificationPreferencesService = { get, update };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(notificationPreferencesRouter, { prefix: '/notify', preferencesService });

beforeAll(async () => app.ready());
beforeEach(() => {
  get.mockClear();
  update.mockClear();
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

describe('GET /notify/preferences', () => {
  it.each(Object.values(Role))('returns preferences for %s', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/notify/preferences',
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual(preferences);
    expect(get).toHaveBeenLastCalledWith({ userId: USER_ID, personId: PERSON_ID, roles: [role] });
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/notify/preferences' });

    expect(response.statusCode).toBe(401);
  });

  it('rejects refresh tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/notify/preferences',
      headers: { authorization: `Bearer ${accessToken(Role.Member, 'refresh')}` },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('PATCH /notify/preferences', () => {
  it('updates preferences for the authenticated user', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/notify/preferences',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { emailEnabled: false, scheduleReminderDays: 5 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      emailEnabled: false,
      scheduleReminderDays: 5,
      updatedAt: '2026-08-11T00:00:00.000Z',
    });
    expect(update).toHaveBeenCalledWith(
      { userId: USER_ID, personId: PERSON_ID, roles: [Role.Member] },
      { emailEnabled: false, scheduleReminderDays: 5 },
    );
  });

  it('rejects an empty body', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/notify/preferences',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects out-of-range reminder days', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/notify/preferences',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
      payload: { scheduleReminderDays: 45 },
    });

    expect(response.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
