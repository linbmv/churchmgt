import {
  AttendanceMethod,
  MeetingType,
  PersonType,
  Role,
  RosterMode,
  type UUID,
} from '@pacams/shared';
import { describe, expect, it } from 'vitest';

import type { Database } from '../../src/db/client';
import {
  attendance,
  auditEvents,
  groupMemberships,
  groups,
  meetingRoster,
  meetings,
  people,
} from '../../src/db/schema';
import {
  DatabaseCheckInService,
  DefaultCheckInService,
  type CheckInStore,
} from '../../src/modules/meetings/checkin';
import type { MeetingActor } from '../../src/modules/meetings/meetings';
import { DefaultQrTokenService, type QrTokenCodec } from '../../src/modules/meetings/qr';
import { DatabaseQuickRegistrationService } from '../../src/modules/meetings/quick-reg';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ACTOR_PERSON_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_PERSON_ID = '44444444-4444-4444-8444-444444444444';
const MEETING_ID = '55555555-5555-4555-8555-555555555555';
const ATTENDANCE_ID = '66666666-6666-4666-8666-666666666666';
const GROUP_ID = '77777777-7777-4777-8777-777777777777';
const AUDIT_ID = '88888888-8888-4888-8888-888888888888';
const FIRST_CREATED_PERSON_ID = '99999999-9999-4999-8999-999999999999';
const SECOND_CREATED_PERSON_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-08-04T12:00:00.000Z');

function actor(role: Role, personId: UUID = ACTOR_PERSON_ID): MeetingActor {
  return {
    userId: USER_ID,
    personId,
    roles: [role],
    assignments: [{ role, scopeType: null, scopeId: null }],
  };
}

interface InsertCapture {
  table: unknown;
  values: unknown;
}

function createCheckInDatabase(): {
  db: Database;
  inserts: InsertCapture[];
} {
  const inserts: InsertCapture[] = [];
  const attendanceRows: (typeof attendance.$inferSelect)[] = [];
  const transaction = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => {
            if (table === attendance) return attendanceRows.slice(0, 1);
            if (table === meetings) return [{ id: MEETING_ID, status: 'ongoing' }];
            if (table === people) return [{ id: PERSON_ID }];
            return [];
          },
        }),
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserts.push({ table, values });

        if (table === attendance) {
          const row: typeof attendance.$inferSelect = {
            id: ATTENDANCE_ID,
            meetingId: values.meetingId as UUID,
            personId: values.personId as UUID,
            status: values.status as string,
            method: values.method as string,
            checkedInAt: values.checkedInAt as Date,
            recordedBy: values.recordedBy as UUID,
            onBehalfOf: values.onBehalfOf as UUID | null,
            idempotencyKey: values.idempotencyKey as string,
          };

          return {
            onConflictDoNothing: () => ({
              returning: async () => {
                attendanceRows.push(row);
                return [row];
              },
            }),
          };
        }

        return {
          returning: async () => [{ id: AUDIT_ID }],
        };
      },
    }),
  };
  const db = {
    transaction: async <T>(callback: (value: typeof transaction) => Promise<T>): Promise<T> =>
      callback(transaction),
  } as unknown as Database;

  return { db, inserts };
}

type CheckInStoreResult = Awaited<ReturnType<CheckInStore['create']>>;
type StoredAttendance = Extract<CheckInStoreResult, { kind: 'created' }>['attendance'];

function createMemoryCheckInStore(): CheckInStore {
  const byIdempotencyKey = new Map<string, StoredAttendance>();
  const byMeetingPerson = new Map<string, StoredAttendance>();

  return {
    async create(draft) {
      const idempotent = byIdempotencyKey.get(draft.idempotencyKey);
      if (idempotent) return { kind: 'idempotent', attendance: idempotent };

      const meetingPersonKey = `${draft.meetingId}:${draft.personId}`;
      const existing = byMeetingPerson.get(meetingPersonKey);
      if (existing) return { kind: 'already_checked_in', attendance: existing };

      const row: StoredAttendance = {
        id: ATTENDANCE_ID,
        meetingId: draft.meetingId,
        personId: draft.personId,
        status: 'present',
        method: draft.method,
        checkedInAt: draft.checkedInAt,
        recordedBy: draft.recordedBy,
        onBehalfOf: draft.onBehalfOf,
        idempotencyKey: draft.idempotencyKey,
      };
      byIdempotencyKey.set(draft.idempotencyKey, row);
      byMeetingPerson.set(meetingPersonKey, row);
      return { kind: 'created', attendance: row };
    },
  };
}

function createQuickRegistrationDatabase(candidateRows: Record<string, unknown>[] = []): {
  db: Database;
  inserts: InsertCapture[];
} {
  const inserts: InsertCapture[] = [];
  const createdPersonIds = [FIRST_CREATED_PERSON_ID, SECOND_CREATED_PERSON_ID];
  const transaction = {
    select: () => ({
      from: (table: unknown) => {
        const rows: Record<string, unknown>[] =
          table === meetings
            ? [
                {
                  id: MEETING_ID,
                  meetingType: MeetingType.Gospel,
                  rosterMode: RosterMode.Open,
                  status: 'ongoing',
                },
              ]
            : table === people
              ? candidateRows
              : table === groups
                ? [{ id: GROUP_ID }]
                : [];
        const builder = {
          where: () => builder,
          orderBy: () => builder,
          limit: async (count: number) => rows.slice(0, count),
          then: <TResult1 = Record<string, unknown>[], TResult2 = never>(
            onfulfilled?:
              ((value: Record<string, unknown>[]) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ): Promise<TResult1 | TResult2> => Promise.resolve(rows).then(onfulfilled, onrejected),
        };
        return builder;
      },
    }),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        inserts.push({ table, values });
        const rows = Array.isArray(values) ? values : [values];
        let returnedRows: Record<string, unknown>[] = [];

        if (table === people) {
          returnedRows = rows.map((value, index) => {
            const person = value as Record<string, unknown>;
            return {
              id: createdPersonIds[index],
              displayName: person.displayName,
              pinyinFull: person.pinyinFull,
              pinyinInitials: person.pinyinInitials,
            };
          });
        } else if (table === attendance) {
          returnedRows = rows.map((value, index) => ({
            id: index === 0 ? ATTENDANCE_ID : AUDIT_ID,
            ...(value as Record<string, unknown>),
          }));
        }

        const builder = {
          returning: async () => returnedRows,
          onConflictDoNothing: async () => undefined,
          then: <TResult1 = undefined, TResult2 = never>(
            onfulfilled?: ((value: undefined) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ): Promise<TResult1 | TResult2> =>
            Promise.resolve(undefined).then(onfulfilled, onrejected),
        };
        return builder;
      },
    }),
  };
  const db = {
    transaction: async <T>(callback: (value: typeof transaction) => Promise<T>): Promise<T> =>
      callback(transaction),
  } as unknown as Database;

  return { db, inserts };
}

function insertedValues(inserts: InsertCapture[], table: unknown): Record<string, unknown>[] {
  const values = inserts.find((insert) => insert.table === table)?.values;
  if (!values) return [];
  return (Array.isArray(values) ? values : [values]) as Record<string, unknown>[];
}

describe('meeting check-in', () => {
  it('returns the original attendance for a repeated idempotency key', async () => {
    const { db } = createCheckInDatabase();
    const service = new DatabaseCheckInService(db, () => NOW);
    const first = await service.checkIn(actor(Role.Admin), MEETING_ID, {
      person_id: PERSON_ID,
      method: AttendanceMethod.RollCall,
      idempotency_key: 'same-key',
    });
    const replay = await service.checkIn(actor(Role.Admin), MEETING_ID, {
      person_id: OTHER_PERSON_ID,
      method: AttendanceMethod.Self,
      idempotency_key: 'same-key',
    });

    expect(first.replayed).toBe(false);
    expect(replay).toEqual({ attendance: first.attendance, replayed: true });
  });

  it('records the real operator, represented person, and audit event for proxy check-in', async () => {
    const { db, inserts } = createCheckInDatabase();
    const service = new DatabaseCheckInService(db, () => NOW);
    const result = await service.checkIn(
      actor(Role.Member),
      MEETING_ID,
      {
        person_id: PERSON_ID,
        method: AttendanceMethod.Proxy,
        idempotency_key: 'proxy-key',
      },
      { auditIp: '127.0.0.1' },
    );

    expect(result.attendance).toMatchObject({
      recordedBy: USER_ID,
      onBehalfOf: PERSON_ID,
      method: AttendanceMethod.Proxy,
    });
    expect(insertedValues(inserts, auditEvents)[0]).toMatchObject({
      actorUserId: USER_ID,
      action: 'attendance.proxy_checkin',
      entity: 'attendance',
      entityId: ATTENDANCE_ID,
      ip: '127.0.0.1',
    });
  });

  it('rejects a second redemption of the same QR token', async () => {
    const checkInService = new DefaultCheckInService(createMemoryCheckInStore(), () => NOW);
    const codec: QrTokenCodec = {
      sign: (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url'),
      verify: (token) => JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as unknown,
    };
    const qrService = new DefaultQrTokenService(
      { getStatus: async () => 'ongoing' },
      checkInService,
      codec,
      () => NOW,
      () => 'single-use-nonce',
    );
    const issued = await qrService.issue(actor(Role.GroupLeader), MEETING_ID);
    const attendee = actor(Role.Member, PERSON_ID);

    await expect(qrService.redeem(attendee, issued.token)).resolves.toMatchObject({
      replayed: false,
      attendance: { personId: PERSON_ID, method: AttendanceMethod.Qr },
    });
    await expect(qrService.redeem(attendee, issued.token)).rejects.toMatchObject({
      code: 'QR_TOKEN_ALREADY_USED',
      statusCode: 409,
    });
    expect(issued.expires_at).toBe('2026-08-04T12:01:00.000Z');
  });

  it('creates gospel contacts, pinyin, membership, roster, and attendance in one quick-reg call', async () => {
    const { db, inserts } = createQuickRegistrationDatabase();
    const service = new DatabaseQuickRegistrationService(db, () => NOW);
    const result = await service.register(actor(Role.Admin), MEETING_ID, {
      names: ['张三', '李四'],
    });

    expect(result.duplicates).toEqual([]);
    expect(result.created.map((item) => item.person)).toEqual([
      expect.objectContaining({
        id: FIRST_CREATED_PERSON_ID,
        displayName: '张三',
        personType: PersonType.GospelFriend,
        pinyinFull: 'zhangsan',
        pinyinInitials: 'zs',
        groupId: GROUP_ID,
      }),
      expect.objectContaining({
        id: SECOND_CREATED_PERSON_ID,
        displayName: '李四',
        personType: PersonType.GospelFriend,
        pinyinFull: 'lisi',
        pinyinInitials: 'ls',
        groupId: GROUP_ID,
      }),
    ]);
    expect(insertedValues(inserts, people)).toEqual([
      expect.objectContaining({ displayName: '张三', personType: PersonType.GospelFriend }),
      expect.objectContaining({ displayName: '李四', personType: PersonType.GospelFriend }),
    ]);
    expect(insertedValues(inserts, groupMemberships)).toEqual([
      expect.objectContaining({ groupId: GROUP_ID, personId: FIRST_CREATED_PERSON_ID }),
      expect.objectContaining({ groupId: GROUP_ID, personId: SECOND_CREATED_PERSON_ID }),
    ]);
    expect(insertedValues(inserts, meetingRoster)).toEqual([
      expect.objectContaining({ personId: FIRST_CREATED_PERSON_ID, source: 'walk_in' }),
      expect.objectContaining({ personId: SECOND_CREATED_PERSON_ID, source: 'walk_in' }),
    ]);
    expect(insertedValues(inserts, attendance)).toEqual([
      expect.objectContaining({
        personId: FIRST_CREATED_PERSON_ID,
        method: AttendanceMethod.QuickRegistration,
        recordedBy: USER_ID,
      }),
      expect.objectContaining({
        personId: SECOND_CREATED_PERSON_ID,
        method: AttendanceMethod.QuickRegistration,
        recordedBy: USER_ID,
      }),
    ]);
  });

  it('returns active same-name contacts as candidates without creating another contact', async () => {
    const { db, inserts } = createQuickRegistrationDatabase([
      { id: PERSON_ID, displayName: '张三', personType: PersonType.Member },
      { id: OTHER_PERSON_ID, displayName: '张三', personType: PersonType.GospelFriend },
    ]);
    const service = new DatabaseQuickRegistrationService(db, () => NOW);
    const result = await service.register(actor(Role.Admin), MEETING_ID, { names: ['张三'] });

    expect(result).toEqual({
      created: [],
      duplicates: [
        {
          name: '张三',
          candidates: [
            { id: PERSON_ID, displayName: '张三', personType: PersonType.Member },
            {
              id: OTHER_PERSON_ID,
              displayName: '张三',
              personType: PersonType.GospelFriend,
            },
          ],
        },
      ],
    });
    expect(inserts).toEqual([]);
  });
});
