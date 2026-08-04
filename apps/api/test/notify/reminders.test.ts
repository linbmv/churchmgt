import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { StubReminderEmailSender, isReminderEmailEnabled } from '../../src/modules/notify/email';
import { notifyRouter } from '../../src/modules/notify/router';
import { upcomingBirthday } from '../../src/modules/notify/service';
import type { NotifyService } from '../../src/modules/notify/types';

const JWT_SECRET = 'notify-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';

const reminders = vi.fn(async () => ({ items: [] }));
const notifyService: NotifyService = { reminders };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(notifyRouter, { prefix: '/notify', notifyService });

beforeAll(async () => app.ready());
beforeEach(() => reminders.mockClear());
afterAll(async () => app.close());

function token(role: Role, tokenType: 'access' | 'refresh' = 'access'): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType,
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

describe('notification permission matrix', () => {
  it.each(Object.values(Role))('allows %s to read the application notification center', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/notify/reminders',
      headers: { authorization: `Bearer ${token(role)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ items: [] });
    expect(reminders).toHaveBeenLastCalledWith(
      expect.objectContaining({ roles: [role], personId: PERSON_ID }),
    );
  });

  it('rejects refresh tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/notify/reminders',
      headers: { authorization: `Bearer ${token(Role.Member, 'refresh')}` },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('birthday reminder window', () => {
  it('includes birthdays across a year boundary', () => {
    expect(upcomingBirthday('1980-01-02', new Date('2026-12-31T18:00:00.000Z'))).toEqual({
      date: '2027-01-02',
      daysUntil: 2,
    });
  });

  it('excludes birthdays outside the three-day window', () => {
    expect(upcomingBirthday('1980-01-05', new Date('2026-12-31T18:00:00.000Z'))).toBeNull();
  });
});

describe('email reminder stub', () => {
  it('defaults to disabled unless the configuration switch is true', async () => {
    expect(isReminderEmailEnabled(undefined)).toBe(false);
    expect(isReminderEmailEnabled('TRUE')).toBe(true);

    const disabled = new StubReminderEmailSender(false);
    const enabled = new StubReminderEmailSender(true);
    const request = { recipientUserId: USER_ID, items: [] };

    await expect(disabled.send(request)).resolves.toEqual({ status: 'disabled', attempted: 0 });
    await expect(enabled.send(request)).resolves.toEqual({ status: 'stubbed', attempted: 0 });
  });
});
