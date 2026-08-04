import {
  AttendanceMethod,
  AttendanceStatus,
  type Attendance,
  type CheckInRequestDto,
  type CheckInResponseDto,
  type UUID,
} from '@pacams/shared';
import { and, eq, isNull } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { attendance, auditEvents, meetings, people } from '../../db/schema';
import type { MeetingActor } from './meetings';

export interface CheckInOptions {
  auditIp?: string;
  rejectIdempotencyReplay?: boolean;
}

export interface CheckInService {
  checkIn(
    actor: MeetingActor,
    meetingId: UUID,
    input: CheckInRequestDto,
    options?: CheckInOptions,
  ): Promise<CheckInResponseDto>;
}

interface CheckInDraft {
  meetingId: UUID;
  personId: UUID;
  method: CheckInRequestDto['method'];
  checkedInAt: Date;
  recordedBy: UUID;
  onBehalfOf: UUID | null;
  idempotencyKey: string;
  auditIp: string;
}

type AttendanceRow = typeof attendance.$inferSelect;

type CheckInStoreResult =
  | { kind: 'created'; attendance: AttendanceRow }
  | { kind: 'idempotent'; attendance: AttendanceRow }
  | { kind: 'already_checked_in'; attendance: AttendanceRow };

export interface CheckInStore {
  create(draft: CheckInDraft): Promise<CheckInStoreResult>;
}

export function checkInHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function toAttendance(row: AttendanceRow): Attendance {
  return {
    id: row.id,
    meetingId: row.meetingId,
    personId: row.personId,
    status: row.status as Attendance['status'],
    method: row.method as Attendance['method'],
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    recordedBy: row.recordedBy,
    onBehalfOf: row.onBehalfOf,
    idempotencyKey: row.idempotencyKey,
  };
}

export class DefaultCheckInService implements CheckInService {
  constructor(
    private readonly store: CheckInStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async checkIn(
    actor: MeetingActor,
    meetingId: UUID,
    input: CheckInRequestDto,
    options: CheckInOptions = {},
  ): Promise<CheckInResponseDto> {
    const idempotencyKey = input.idempotency_key.trim();

    if (!idempotencyKey) {
      throw checkInHttpError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency key is required');
    }

    const result = await this.store.create({
      meetingId,
      personId: input.person_id,
      method: input.method,
      checkedInAt: this.now(),
      recordedBy: actor.userId,
      onBehalfOf: input.method === AttendanceMethod.Proxy ? input.person_id : null,
      idempotencyKey,
      auditIp: options.auditIp ?? '0.0.0.0',
    });

    if (result.kind === 'idempotent') {
      if (options.rejectIdempotencyReplay) {
        throw checkInHttpError(409, 'QR_TOKEN_ALREADY_USED', 'QR token has already been used');
      }

      return { attendance: toAttendance(result.attendance), replayed: true };
    }

    if (result.kind === 'already_checked_in') {
      throw checkInHttpError(
        409,
        'ALREADY_CHECKED_IN',
        'Person is already checked in to this meeting',
      );
    }

    return { attendance: toAttendance(result.attendance), replayed: false };
  }
}

export class DatabaseCheckInStore implements CheckInStore {
  constructor(private readonly db: Database) {}

  create(draft: CheckInDraft): Promise<CheckInStoreResult> {
    return this.db.transaction(async (transaction) => {
      const [idempotent] = await transaction
        .select()
        .from(attendance)
        .where(eq(attendance.idempotencyKey, draft.idempotencyKey))
        .limit(1);

      if (idempotent) {
        return { kind: 'idempotent', attendance: idempotent };
      }

      const [meeting] = await transaction
        .select({ id: meetings.id, status: meetings.status })
        .from(meetings)
        .where(eq(meetings.id, draft.meetingId))
        .limit(1);

      if (!meeting) {
        throw checkInHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
      }

      if (meeting.status === 'cancelled') {
        throw checkInHttpError(409, 'MEETING_CANCELLED', 'Cancelled meetings cannot be checked in');
      }

      const [person] = await transaction
        .select({ id: people.id })
        .from(people)
        .where(
          and(
            eq(people.id, draft.personId),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        )
        .limit(1);

      if (!person) {
        throw checkInHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
      }

      const [created] = await transaction
        .insert(attendance)
        .values({
          meetingId: draft.meetingId,
          personId: draft.personId,
          status: AttendanceStatus.Present,
          method: draft.method,
          checkedInAt: draft.checkedInAt,
          recordedBy: draft.recordedBy,
          onBehalfOf: draft.onBehalfOf,
          idempotencyKey: draft.idempotencyKey,
        })
        .onConflictDoNothing()
        .returning();

      if (created) {
        if (draft.method === AttendanceMethod.Proxy) {
          const [audit] = await transaction
            .insert(auditEvents)
            .values({
              actorUserId: draft.recordedBy,
              action: 'attendance.proxy_checkin',
              entity: 'attendance',
              entityId: created.id,
              field: 'on_behalf_of',
              ip: draft.auditIp,
            })
            .returning({ id: auditEvents.id });

          if (!audit) {
            throw checkInHttpError(500, 'AUDIT_WRITE_FAILED', 'Proxy check-in audit failed');
          }
        }

        return { kind: 'created', attendance: created };
      }

      const [racedIdempotent] = await transaction
        .select()
        .from(attendance)
        .where(eq(attendance.idempotencyKey, draft.idempotencyKey))
        .limit(1);

      if (racedIdempotent) {
        return { kind: 'idempotent', attendance: racedIdempotent };
      }

      const [existingAttendance] = await transaction
        .select()
        .from(attendance)
        .where(
          and(eq(attendance.meetingId, draft.meetingId), eq(attendance.personId, draft.personId)),
        )
        .limit(1);

      if (existingAttendance) {
        return { kind: 'already_checked_in', attendance: existingAttendance };
      }

      throw checkInHttpError(409, 'CHECKIN_CONFLICT', 'Check-in conflicted with another request');
    });
  }
}

export class DatabaseCheckInService extends DefaultCheckInService {
  constructor(db: Database, now: () => Date = () => new Date()) {
    super(new DatabaseCheckInStore(db), now);
  }
}

export class LazyDatabaseCheckInService implements CheckInService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseCheckInService | null = null;

  checkIn(
    actor: MeetingActor,
    meetingId: UUID,
    input: CheckInRequestDto,
    options?: CheckInOptions,
  ): Promise<CheckInResponseDto> {
    return this.getService().checkIn(actor, meetingId, input, options);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseCheckInService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseCheckInService(this.connection.db);
    }

    return this.service;
  }
}
