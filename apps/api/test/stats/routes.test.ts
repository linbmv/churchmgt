import fastifyJwt from '@fastify/jwt';
import { Role, type UUID } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { resolveStatsGroupScope } from '../../src/modules/stats/access';
import { statsRouter } from '../../src/modules/stats/router';
import type { StatsActor, StatsService } from '../../src/modules/stats/types';

const JWT_SECRET = 'stats-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const GROUP_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_GROUP_ID = '44444444-4444-4444-8444-444444444444';

const attendanceTrend = vi.fn(async () => ({
  from: '2026-08-01',
  to: '2026-08-31',
  points: [],
}));
const groupComparison = vi.fn(async () => ({
  from: '2026-08-01',
  to: '2026-08-31',
  groups: [],
}));
const personalAttendance = vi.fn(async () => ({
  from: '2026-08-01',
  to: '2026-08-31',
  personId: PERSON_ID,
  displayName: 'Person One',
  meetingCount: 0,
  rosterCount: 0,
  presentCount: 0,
  absentCount: 0,
  leaveCount: 0,
  attendanceRate: 0,
  history: [],
}));
const consecutiveAbsences = vi.fn(async () => ({
  from: '2026-08-01',
  to: '2026-08-31',
  minimum: 2,
  people: [],
}));
const statsService: StatsService = {
  attendanceTrend,
  groupComparison,
  personalAttendance,
  consecutiveAbsences,
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(statsRouter, { prefix: '/stats', statsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function token(role: Role, groupId: UUID | null = null): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: groupId ? 'group' : null, scopeId: groupId }],
    mustChangePassword: false,
  });
}

function authorization(role: Role, groupId: UUID | null = null): { authorization: string } {
  return { authorization: `Bearer ${token(role, groupId)}` };
}

describe('statistics permissions', () => {
  it.each([Role.SuperAdmin, Role.Admin])(
    'allows %s to read the church-wide trend',
    async (role) => {
      const response = await app.inject({
        method: 'GET',
        url: '/stats/attendance?from=2026-08-01&to=2026-08-31',
        headers: authorization(role),
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(attendanceTrend).toHaveBeenLastCalledWith(expect.objectContaining({ roles: [role] }), {
        from: '2026-08-01',
        to: '2026-08-31',
      });
    },
  );

  it('forwards a group leader assignment for service-level scoping', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/stats/attendance/groups?from=2026-08-01&to=2026-08-31&group=${GROUP_ID}`,
      headers: authorization(Role.GroupLeader, GROUP_ID),
    });

    expect(response.statusCode).toBe(200);
    expect(groupComparison).toHaveBeenLastCalledWith(
      expect.objectContaining({
        roles: [Role.GroupLeader],
        assignments: [{ role: Role.GroupLeader, scopeType: 'group', scopeId: GROUP_ID }],
      }),
      { from: '2026-08-01', to: '2026-08-31', group: GROUP_ID },
    );
  });

  it('rejects ordinary members', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/stats/attendance?from=2026-08-01&to=2026-08-31',
      headers: authorization(Role.Member),
    });

    expect(response.statusCode).toBe(403);
  });

  it('rejects a group outside the leader assignment', () => {
    const actor: StatsActor = {
      roles: [Role.GroupLeader],
      assignments: [{ role: Role.GroupLeader, scopeType: 'group', scopeId: GROUP_ID }],
    };

    expect(() => resolveStatsGroupScope(actor, OTHER_GROUP_ID)).toThrowError(
      'Statistics are limited to assigned groups',
    );
  });
});

describe('statistics endpoints', () => {
  it('returns personal attendance stats', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/stats/attendance/people/${PERSON_ID}?from=2026-08-01&to=2026-08-31`,
      headers: authorization(Role.Admin),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ personId: PERSON_ID, attendanceRate: 0 });
    expect(personalAttendance).toHaveBeenLastCalledWith(
      expect.objectContaining({ roles: [Role.Admin] }),
      PERSON_ID,
      { from: '2026-08-01', to: '2026-08-31' },
    );
  });

  it('returns the consecutive absence list with a configurable minimum', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/stats/attendance/consecutive-absences?from=2026-08-01&to=2026-08-31&minimum=3',
      headers: authorization(Role.Admin),
    });

    expect(response.statusCode).toBe(200);
    expect(consecutiveAbsences).toHaveBeenLastCalledWith(
      expect.objectContaining({ roles: [Role.Admin] }),
      { from: '2026-08-01', to: '2026-08-31', minimum: 3 },
    );
  });

  it('requires a complete date range', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/stats/attendance?from=2026-08-01',
      headers: authorization(Role.Admin),
    });

    expect(response.statusCode).toBe(400);
  });
});
