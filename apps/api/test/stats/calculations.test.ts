import { AttendanceStatus, type UUID } from '@pacams/shared';
import { describe, expect, it } from 'vitest';

import {
  calculateAttendanceTrend,
  calculateConsecutiveAbsences,
  personalAttendanceHistory,
  summarizeAttendance,
} from '../../src/modules/stats/calculations';
import type { AttendanceFact } from '../../src/modules/stats/types';

const PERSON_A = '11111111-1111-4111-8111-111111111111';
const PERSON_B = '22222222-2222-4222-8222-222222222222';
const PERSON_C = '33333333-3333-4333-8333-333333333333';

function fact(
  personId: UUID,
  meetingId: UUID,
  scheduledAt: string,
  attendanceStatus: AttendanceStatus | null,
  options: Partial<AttendanceFact> = {},
): AttendanceFact {
  return {
    meetingId,
    meetingTitle: `Meeting ${meetingId.slice(0, 4)}`,
    meetingStatus: 'done',
    scheduledAt,
    personId,
    displayName:
      personId === PERSON_A ? 'Person A' : personId === PERSON_B ? 'Person B' : 'Person C',
    attendanceStatus,
    expected: true,
    ...options,
  };
}

describe('attendance calculations', () => {
  it('aggregates completed expected roster rows by Monday-starting week', () => {
    const facts = [
      fact(
        PERSON_A,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Absent,
      ),
      fact(
        PERSON_B,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Leave,
      ),
      fact(
        PERSON_A,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        '2026-08-09T10:00:00.000Z',
        AttendanceStatus.Present,
      ),
      fact(
        PERSON_A,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        '2026-08-10T10:00:00.000Z',
        AttendanceStatus.Absent,
        { meetingStatus: 'planned' },
      ),
      fact(
        PERSON_A,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
        '2026-08-10T10:00:00.000Z',
        AttendanceStatus.Absent,
        { expected: false },
      ),
    ];

    expect(calculateAttendanceTrend(facts, '2026-08-01', '2026-08-31')).toEqual({
      from: '2026-08-01',
      to: '2026-08-31',
      points: [
        {
          date: '2026-08-03',
          meetingCount: 2,
          rosterCount: 3,
          presentCount: 1,
          absentCount: 1,
          leaveCount: 1,
          attendanceRate: 50,
        },
      ],
    });
  });

  it('excludes leave from both absences and the attendance-rate denominator', () => {
    const summary = summarizeAttendance([
      fact(
        PERSON_A,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Present,
      ),
      fact(
        PERSON_B,
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Leave,
      ),
    ]);

    expect(summary).toMatchObject({
      rosterCount: 2,
      presentCount: 1,
      absentCount: 0,
      leaveCount: 1,
      attendanceRate: 100,
    });
  });

  it('treats a missing attendance row as absent only for a completed expected meeting', () => {
    const history = personalAttendanceHistory([
      fact(PERSON_A, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', '2026-08-03T10:00:00.000Z', null),
      fact(PERSON_A, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2', '2026-08-10T10:00:00.000Z', null, {
        meetingStatus: 'ongoing',
      }),
    ]);

    expect(history).toHaveLength(1);
    expect(history[0]?.status).toBe(AttendanceStatus.Absent);
  });
});

describe('consecutive absence calculation', () => {
  it('lists only current streaks of at least two completed expected absences', () => {
    const facts = [
      fact(
        PERSON_A,
        'dddddddd-dddd-4ddd-8ddd-ddddddddddd3',
        '2026-08-17T10:00:00.000Z',
        AttendanceStatus.Absent,
      ),
      fact(PERSON_A, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2', '2026-08-10T10:00:00.000Z', null),
      fact(
        PERSON_A,
        'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Present,
      ),
      fact(
        PERSON_B,
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
        '2026-08-17T10:00:00.000Z',
        AttendanceStatus.Absent,
      ),
      fact(
        PERSON_B,
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
        '2026-08-10T10:00:00.000Z',
        AttendanceStatus.Leave,
      ),
      fact(
        PERSON_B,
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
        '2026-08-03T10:00:00.000Z',
        AttendanceStatus.Absent,
      ),
      fact(
        PERSON_C,
        'ffffffff-ffff-4fff-8fff-fffffffffff2',
        '2026-08-17T10:00:00.000Z',
        AttendanceStatus.Absent,
        { meetingStatus: 'planned' },
      ),
      fact(
        PERSON_C,
        'ffffffff-ffff-4fff-8fff-fffffffffff1',
        '2026-08-10T10:00:00.000Z',
        AttendanceStatus.Absent,
      ),
    ];

    expect(calculateConsecutiveAbsences(facts)).toEqual([
      {
        personId: PERSON_A,
        displayName: 'Person A',
        consecutiveAbsences: 2,
        lastMissedAt: '2026-08-17T10:00:00.000Z',
      },
    ]);
  });
});
