import { Role } from '@pacams/shared';
import { describe, expect, it } from 'vitest';

import {
  canRequestSwap,
  canResolveSwap,
  isScheduleAdministrator,
} from '../../src/modules/schedules/access';
import { addDays, computeScheduleConflicts } from '../../src/modules/schedules/service';
import type { ScheduleActor, ServiceScheduleResponse } from '../../src/modules/schedules/types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_PERSON_ID = '33333333-3333-4333-8333-333333333333';

function actor(role: Role): ScheduleActor {
  return { userId: USER_ID, personId: PERSON_ID, roles: [role] };
}

function schedule(overrides: Partial<ServiceScheduleResponse>): ServiceScheduleResponse {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    date: '2026-08-09',
    serviceType: 'sunday_morning',
    position: '司琴',
    personId: PERSON_ID,
    personName: '张三',
    person: { id: PERSON_ID, displayName: '张三' },
    assignedBy: null,
    status: 'pending',
    notes: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('schedule access rules', () => {
  it('treats super admins and admins as schedule administrators', () => {
    expect(isScheduleAdministrator(actor(Role.SuperAdmin))).toBe(true);
    expect(isScheduleAdministrator(actor(Role.Admin))).toBe(true);
    expect(isScheduleAdministrator(actor(Role.GroupLeader))).toBe(false);
    expect(isScheduleAdministrator(actor(Role.Member))).toBe(false);
  });

  it('lets only the assigned member or an administrator request a swap', () => {
    expect(canRequestSwap(actor(Role.Member), PERSON_ID)).toBe(true);
    expect(canRequestSwap(actor(Role.Member), OTHER_PERSON_ID)).toBe(false);
    expect(canRequestSwap(actor(Role.Member), null)).toBe(false);
    expect(canRequestSwap(actor(Role.Admin), OTHER_PERSON_ID)).toBe(true);
  });

  it('lets only the swap target or an administrator resolve a swap', () => {
    expect(canResolveSwap(actor(Role.Member), USER_ID)).toBe(true);
    expect(canResolveSwap(actor(Role.Member), OTHER_PERSON_ID)).toBe(false);
    expect(canResolveSwap(actor(Role.Member), null)).toBe(false);
    expect(canResolveSwap(actor(Role.Admin), null)).toBe(true);
  });
});

describe('addDays', () => {
  it('shifts ISO dates across month and year boundaries', () => {
    expect(addDays('2026-08-11', -7)).toBe('2026-08-04');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-02-26', 7)).toBe('2026-03-05');
  });
});

describe('computeScheduleConflicts', () => {
  it('flags the same person twice in one service slot', () => {
    const first = schedule({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    const second = schedule({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', position: '领唱' });

    expect(computeScheduleConflicts([first, second])).toEqual([
      {
        scheduleIds: [first.id, second.id],
        date: '2026-08-09',
        serviceType: 'sunday_morning',
        personId: PERSON_ID,
        personName: '张三',
      },
    ]);
  });

  it('ignores vacancies and distinct slots', () => {
    const vacancy = schedule({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', personId: null });
    const otherDay = schedule({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', date: '2026-08-16' });
    const otherService = schedule({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      serviceType: 'friday_prayer',
    });

    expect(computeScheduleConflicts([vacancy, otherDay, otherService, schedule({})])).toEqual([]);
  });
});
