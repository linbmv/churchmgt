import { Role } from '@pacams/shared';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { buildVisitListCondition, DELETED_VISIT_TAG } from '../../src/modules/visits/service';
import type { VisitActor } from '../../src/modules/visits/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const dialect = new PgDialect();

function actor(role: Role): VisitActor {
  return { userId: USER_ID, roles: [role] };
}

describe('visit query-layer visibility', () => {
  it.each([Role.GroupLeader, Role.Member])(
    'limits %s to rows where the current user is a visit worker',
    (role) => {
      const query = dialect.sqlToQuery(buildVisitListCondition(actor(role), {}));

      expect(query.sql).toContain('from "visit_workers"');
      expect(query.sql).toContain('"visit_workers"."visit_id" = "visits"."id"');
      expect(query.sql).toContain('"visit_workers"."user_id" = $2');
      expect(query.params).toEqual([DELETED_VISIT_TAG, USER_ID]);
    },
  );

  it.each([Role.SuperAdmin, Role.Admin])('does not worker-scope %s', (role) => {
    const query = dialect.sqlToQuery(buildVisitListCondition(actor(role), {}));

    expect(query.sql).not.toContain('visit_workers');
    expect(query.params).toEqual([DELETED_VISIT_TAG]);
  });

  it('adds person and inclusive date filters to the visible-row query', () => {
    const query = dialect.sqlToQuery(
      buildVisitListCondition(actor(Role.Member), {
        person: PERSON_ID,
        from: '2026-08-01',
        to: '2026-08-31',
      }),
    );

    expect(query.sql).toContain('from "visit_subjects"');
    expect(query.sql).toContain('"visits"."occurred_at" >=');
    expect(query.sql).toContain('"visits"."occurred_at" <=');
    expect(query.params).toEqual([
      DELETED_VISIT_TAG,
      USER_ID,
      PERSON_ID,
      '2026-08-01',
      '2026-08-31',
    ]);
  });

  it('excludes soft-deleted visits for every role', () => {
    for (const role of Object.values(Role)) {
      const query = dialect.sqlToQuery(buildVisitListCondition(actor(role), {}));

      expect(query.sql).toContain('not ($1 = any("visits"."tags"))');
      expect(query.params[0]).toBe(DELETED_VISIT_TAG);
    }
  });
});
