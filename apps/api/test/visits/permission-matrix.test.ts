import fastifyJwt from '@fastify/jwt';
import {
  Role,
  type CreateVisitRequestDto,
  type UUID,
  type VisitDto,
  type VisitFollowUpListItemDto,
} from '@pacams/shared';
import type { InjectOptions } from 'fastify';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { canManageVisit, isVisitAdministrator } from '../../src/modules/visits/access';
import { visitsRouter } from '../../src/modules/visits/router';
import type { VisitActor, VisitsService } from '../../src/modules/visits/types';

const VIEWER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_PERSON_ID = '44444444-4444-4444-8444-444444444444';
const OWN_VISIT_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_VISIT_ID = '66666666-6666-4666-8666-666666666666';
const JWT_SECRET = 'test-visit-permission-matrix-secret-at-least-32-characters';

const ownVisit: VisitDto = {
  id: OWN_VISIT_ID,
  occurredAt: '2026-08-04',
  summary: '本人参与的探访',
  tags: ['关怀'],
  followUpNote: '本人待跟进',
  followUpAt: '2026-08-05',
  createdBy: VIEWER_ID,
  subjects: [{ personId: PERSON_ID, displayName: '本人被访者' }],
  workers: [{ userId: VIEWER_ID, displayName: '当前用户' }],
};
const otherVisit: VisitDto = {
  id: OTHER_VISIT_ID,
  occurredAt: '2026-08-03',
  summary: '他人探访',
  tags: ['祷告'],
  followUpNote: '他人待跟进',
  followUpAt: '2026-08-06',
  createdBy: OTHER_USER_ID,
  subjects: [{ personId: OTHER_PERSON_ID, displayName: '他人被访者' }],
  workers: [{ userId: OTHER_USER_ID, displayName: '其他探访人' }],
};
const records = [ownVisit, otherVisit];

function forbidden(): Error {
  return Object.assign(new Error('Only the creator or an administrator can manage this visit'), {
    code: 'VISIT_MANAGE_FORBIDDEN',
    statusCode: 403,
  });
}

function visibleVisits(actor: VisitActor): VisitDto[] {
  return isVisitAdministrator(actor)
    ? records
    : records.filter((visit) => visit.workers.some((worker) => worker.userId === actor.userId));
}

function toFollowUp(visit: VisitDto): VisitFollowUpListItemDto {
  return {
    visitId: visit.id,
    occurredAt: visit.occurredAt,
    summary: visit.summary,
    tags: visit.tags,
    followUpNote: visit.followUpNote!,
    followUpAt: visit.followUpAt,
    isOverdue: false,
    subjects: visit.subjects,
    workers: visit.workers,
  };
}

const visitsService: VisitsService = {
  list: (actor: VisitActor) => Promise.resolve(visibleVisits(actor)),
  followUps: (actor: VisitActor) => Promise.resolve(visibleVisits(actor).map(toFollowUp)),
  create: (actor: VisitActor, input: CreateVisitRequestDto) =>
    Promise.resolve({
      ...ownVisit,
      occurredAt: input.occurredAt,
      summary: input.summary,
      tags: input.tags,
      followUpNote: input.followUp?.note ?? null,
      followUpAt: input.followUp?.at ?? null,
      createdBy: actor.userId,
    }),
  update: (actor: VisitActor, id: UUID) => {
    const visit = records.find((item) => item.id === id)!;
    return canManageVisit(actor, visit.createdBy)
      ? Promise.resolve(visit)
      : Promise.reject(forbidden());
  },
  remove: (actor: VisitActor, id: UUID) => {
    const visit = records.find((item) => item.id === id)!;
    return canManageVisit(actor, visit.createdBy) ? Promise.resolve() : Promise.reject(forbidden());
  },
};
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(visitsRouter, { prefix: '/visits', visitsService });

beforeAll(async () => app.ready());
afterAll(async () => app.close());

function accessToken(role: Role): string {
  return app.jwt.sign({
    sub: VIEWER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [
      {
        role,
        scopeType: role === Role.GroupLeader ? 'group' : null,
        scopeId: role === Role.GroupLeader ? PERSON_ID : null,
      },
    ],
    mustChangePassword: false,
  });
}

interface MatrixEndpoint {
  name: string;
  expected: Record<Role, number>;
  request: (token: string) => InjectOptions;
}

const allOk: Record<Role, number> = {
  [Role.SuperAdmin]: 200,
  [Role.Admin]: 200,
  [Role.GroupLeader]: 200,
  [Role.Member]: 200,
};
const endpoints: MatrixEndpoint[] = [
  {
    name: 'GET /visits',
    expected: allOk,
    request: (token) => ({
      method: 'GET',
      url: '/visits',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'POST /visits',
    expected: {
      [Role.SuperAdmin]: 201,
      [Role.Admin]: 201,
      [Role.GroupLeader]: 201,
      [Role.Member]: 201,
    },
    request: (token) => ({
      method: 'POST',
      url: '/visits',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        occurredAt: '2026-08-04',
        summary: '新增探访',
        subjectIds: [PERSON_ID],
        workerIds: [VIEWER_ID],
        tags: ['关怀'],
        followUp: null,
      },
    }),
  },
  {
    name: 'GET /visits/follow-ups',
    expected: allOk,
    request: (token) => ({
      method: 'GET',
      url: '/visits/follow-ups',
      headers: { authorization: `Bearer ${token}` },
    }),
  },
  {
    name: 'PATCH another users visit',
    expected: {
      [Role.SuperAdmin]: 200,
      [Role.Admin]: 200,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (token) => ({
      method: 'PATCH',
      url: `/visits/${OTHER_VISIT_ID}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { summary: '尝试更新他人探访' },
    }),
  },
  {
    name: 'DELETE another users visit',
    expected: {
      [Role.SuperAdmin]: 204,
      [Role.Admin]: 204,
      [Role.GroupLeader]: 403,
      [Role.Member]: 403,
    },
    request: (token) => ({
      method: 'DELETE',
      url: `/visits/${OTHER_VISIT_ID}`,
      headers: { authorization: `Bearer ${token}` },
    }),
  },
];

describe('visits permission matrix', () => {
  for (const role of Object.values(Role)) {
    for (const endpoint of endpoints) {
      it(`${role} x ${endpoint.name} -> ${endpoint.expected[role]}`, async () => {
        const response = await app.inject(endpoint.request(accessToken(role)));

        expect(response.statusCode).toBe(endpoint.expected[role]);
      });
    }
  }

  it.each([Role.GroupLeader, Role.Member])('hides other visits from %s lists', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/visits',
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(response.json()).toEqual([ownVisit]);
  });

  it.each([Role.GroupLeader, Role.Member])('hides other follow-ups from %s', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/visits/follow-ups',
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(response.json().map((item: VisitFollowUpListItemDto) => item.visitId)).toEqual([
      OWN_VISIT_ID,
    ]);
  });

  it.each([Role.SuperAdmin, Role.Admin])('shows all visits to %s', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/visits',
      headers: { authorization: `Bearer ${accessToken(role)}` },
    });

    expect(response.json().map((item: VisitDto) => item.id)).toEqual([
      OWN_VISIT_ID,
      OTHER_VISIT_ID,
    ]);
  });
});
