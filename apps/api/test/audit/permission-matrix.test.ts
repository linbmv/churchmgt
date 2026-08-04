import fastifyJwt from '@fastify/jwt';
import { Role } from '@pacams/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { auditRouter } from '../../src/modules/audit/router';
import { auditDateBounds } from '../../src/modules/audit/service';
import type { AuditService } from '../../src/modules/audit/types';

const JWT_SECRET = 'audit-test-secret-that-is-at-least-32-characters';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR_ID = '33333333-3333-4333-8333-333333333333';

const list = vi.fn(async () => ({ items: [], page: 1, pageSize: 20, total: 0 }));
const auditService: AuditService = { list };
const app = Fastify();

void app.register(fastifyJwt, { secret: JWT_SECRET });
void app.register(auditRouter, { prefix: '/audit', auditService });

beforeAll(async () => app.ready());
beforeEach(() => list.mockClear());
afterAll(async () => app.close());

function token(role: Role): string {
  return app.jwt.sign({
    sub: USER_ID,
    tokenType: 'access',
    personId: PERSON_ID,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
    mustChangePassword: false,
  });
}

describe('audit permission matrix', () => {
  it.each([
    [Role.SuperAdmin, 200],
    [Role.Admin, 200],
    [Role.GroupLeader, 403],
    [Role.Member, 403],
  ] as const)('%s -> %i', async (role, expected) => {
    const response = await app.inject({
      method: 'GET',
      url: '/audit',
      headers: { authorization: `Bearer ${token(role)}` },
    });

    expect(response.statusCode).toBe(expected);
    if (expected === 200) expect(response.headers['cache-control']).toBe('no-store');
  });

  it('forwards filters and pagination to the audit service', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/audit?entity=person&actor=${ACTOR_ID}&from=2026-08-01&to=2026-08-04&page=2&pageSize=10`,
      headers: { authorization: `Bearer ${token(Role.Admin)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(list).toHaveBeenLastCalledWith({
      entity: 'person',
      actor: ACTOR_ID,
      from: '2026-08-01',
      to: '2026-08-04',
      page: 2,
      pageSize: 10,
    });
  });

  it('does not forward undeclared filters', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/audit?field=phone',
      headers: { authorization: `Bearer ${token(Role.SuperAdmin)}` },
    });

    expect(response.statusCode).toBe(200);
    expect(list).toHaveBeenLastCalledWith({});
  });
});

describe('audit date range', () => {
  it('uses an exclusive boundary after the requested to date', () => {
    expect(auditDateBounds({ from: '2026-08-01', to: '2026-08-04' })).toEqual({
      from: new Date('2026-08-01T00:00:00.000Z'),
      toExclusive: new Date('2026-08-05T00:00:00.000Z'),
    });
  });

  it('rejects invalid calendar dates and reversed ranges', () => {
    expect(() => auditDateBounds({ from: '2026-02-30' })).toThrow('valid ISO date');
    expect(() => auditDateBounds({ from: '2026-08-05', to: '2026-08-04' })).toThrow(
      'from must not be after to',
    );
  });
});
