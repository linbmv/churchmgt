import fastifyJwt from '@fastify/jwt';
import { Role, type VisitFollowUpListItemDto } from '@pacams/shared';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { visitsRouter } from '../../src/modules/visits/router';
import {
  buildVisitFollowUpCondition,
  buildVisitFollowUpOrder,
  DELETED_VISIT_TAG,
  isVisitFollowUpOverdue,
} from '../../src/modules/visits/service';
import type { VisitActor, VisitsService } from '../../src/modules/visits/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const VISIT_ID = '33333333-3333-4333-8333-333333333333';
const JWT_SECRET = 'test-visit-follow-up-secret-at-least-32-characters';
const dialect = new PgDialect();

const followUp: VisitFollowUpListItemDto = {
  visitId: VISIT_ID,
  occurredAt: '2026-08-01',
  summary: '需要跟进的探访',
  tags: ['关怀'],
  followUpNote: '安排下一次探访',
  followUpAt: '2026-08-03',
  isOverdue: true,
  subjects: [{ personId: PERSON_ID, displayName: '被访者' }],
  workers: [{ userId: USER_ID, displayName: '当前探访人' }],
};
const followUps = vi.fn<(actor: VisitActor) => Promise<VisitFollowUpListItemDto[]>>(() =>
  Promise.resolve([followUp]),
);
const visitsService: VisitsService = {
  list: () => Promise.resolve([]),
  followUps,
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
    assignments: [],
    mustChangePassword: false,
  });
}

describe('GET /visits/follow-ups', () => {
  it('returns the visible follow-up workbench list', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/visits/follow-ups',
      headers: { authorization: `Bearer ${accessToken(Role.Member)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual([followUp]);
    expect(followUps).toHaveBeenCalledWith({ userId: USER_ID, roles: [Role.Member] });
  });

  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/visits/follow-ups' });

    expect(response.statusCode).toBe(401);
  });
});

describe('follow-up query', () => {
  it('applies worker visibility and pending-note filters in SQL', () => {
    const query = dialect.sqlToQuery(
      buildVisitFollowUpCondition({ userId: USER_ID, roles: [Role.GroupLeader] }),
    );

    expect(query.sql).toContain('from "visit_workers"');
    expect(query.sql).toContain('"visits"."follow_up_note" is not null');
    expect(query.params).toEqual([DELETED_VISIT_TAG, USER_ID]);
  });

  it('orders due dates first with null dates last', () => {
    const query = dialect.sqlToQuery(sql.join(buildVisitFollowUpOrder(), sql`, `));

    expect(query.sql).toContain('"visits"."follow_up_at" asc nulls last');
    expect(query.sql).toContain('"visits"."occurred_at" desc');
  });

  it('marks only dates before today as overdue', () => {
    expect(isVisitFollowUpOverdue('2026-08-03', '2026-08-04')).toBe(true);
    expect(isVisitFollowUpOverdue('2026-08-04', '2026-08-04')).toBe(false);
    expect(isVisitFollowUpOverdue(null, '2026-08-04')).toBe(false);
  });
});
