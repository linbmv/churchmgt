import {
  AttendanceMethod,
  AttendanceStatus,
  GroupKind,
  MeetingType,
  PersonType,
  Role,
  RosterMode,
  type Attendance,
  type UUID,
} from '@pacams/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  attendance,
  groupMemberships,
  groups,
  meetingRoster,
  meetings,
  people,
} from '../../db/schema';
import { getPinyinFields } from '../../lib/pinyin';
import type { MeetingActor } from './meetings';

export interface QuickRegistrationInput {
  names: string[];
}

export interface QuickRegistrationCandidate {
  id: UUID;
  displayName: string;
  personType: typeof PersonType.Member | typeof PersonType.GospelFriend;
}

export interface QuickRegistrationDuplicate {
  name: string;
  candidates: QuickRegistrationCandidate[];
}

export interface QuickRegistrationCreated {
  person: {
    id: UUID;
    displayName: string;
    personType: typeof PersonType.GospelFriend;
    pinyinFull: string;
    pinyinInitials: string;
    groupId: UUID;
  };
  attendance: Attendance;
}

export interface QuickRegistrationResult {
  created: QuickRegistrationCreated[];
  duplicates: QuickRegistrationDuplicate[];
}

export interface QuickRegistrationService {
  register(
    actor: MeetingActor,
    meetingId: UUID,
    input: QuickRegistrationInput,
  ): Promise<QuickRegistrationResult>;
}

function quickRegistrationHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function toAttendance(row: typeof attendance.$inferSelect): Attendance {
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

function normalizeNames(names: readonly string[]): string[] {
  const normalized = names.map((name) => name.trim());

  if (normalized.length === 0 || normalized.some((name) => !name)) {
    throw quickRegistrationHttpError(
      400,
      'INVALID_QUICK_REG_NAMES',
      'At least one non-empty name is required',
    );
  }

  return [...new Set(normalized)];
}

export class DatabaseQuickRegistrationService implements QuickRegistrationService {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async register(
    actor: MeetingActor,
    meetingId: UUID,
    input: QuickRegistrationInput,
  ): Promise<QuickRegistrationResult> {
    if (
      !actor.roles.includes(Role.SuperAdmin) &&
      !actor.roles.includes(Role.Admin) &&
      !actor.roles.includes(Role.GroupLeader)
    ) {
      throw quickRegistrationHttpError(
        403,
        'QUICK_REG_FORBIDDEN',
        'Quick registration requires meeting management access',
      );
    }

    const names = normalizeNames(input.names);
    const checkedInAt = this.now();

    return this.db.transaction(async (transaction) => {
      const [meeting] = await transaction
        .select({
          id: meetings.id,
          meetingType: meetings.meetingType,
          rosterMode: meetings.rosterMode,
          status: meetings.status,
        })
        .from(meetings)
        .where(eq(meetings.id, meetingId))
        .limit(1);

      if (!meeting) {
        throw quickRegistrationHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
      }

      if (meeting.meetingType !== MeetingType.Gospel || meeting.rosterMode !== RosterMode.Open) {
        throw quickRegistrationHttpError(
          409,
          'QUICK_REG_REQUIRES_OPEN_GOSPEL_MEETING',
          'Quick registration is only available for open gospel meetings',
        );
      }

      if (meeting.status === 'cancelled') {
        throw quickRegistrationHttpError(
          409,
          'MEETING_CANCELLED',
          'Cancelled meetings cannot accept quick registration',
        );
      }

      const candidateRows = await transaction
        .select({
          id: people.id,
          displayName: people.displayName,
          personType: people.personType,
        })
        .from(people)
        .where(
          and(
            inArray(people.displayName, names),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        )
        .orderBy(asc(people.displayName), asc(people.id));
      const candidatesByName = new Map<string, QuickRegistrationCandidate[]>();

      for (const candidate of candidateRows) {
        const candidates = candidatesByName.get(candidate.displayName) ?? [];
        candidates.push({
          id: candidate.id,
          displayName: candidate.displayName,
          personType: candidate.personType as QuickRegistrationCandidate['personType'],
        });
        candidatesByName.set(candidate.displayName, candidates);
      }

      const duplicates = names.flatMap((name) => {
        const candidates = candidatesByName.get(name);
        return candidates ? [{ name, candidates }] : [];
      });
      const namesToCreate = names.filter((name) => !candidatesByName.has(name));

      if (namesToCreate.length === 0) {
        return { created: [], duplicates };
      }

      const [existingGospelGroup] = await transaction
        .select({ id: groups.id })
        .from(groups)
        .where(and(eq(groups.kind, GroupKind.Gospel), eq(groups.status, 'active')))
        .orderBy(asc(groups.name))
        .limit(1);
      let gospelGroupId = existingGospelGroup?.id;

      if (!gospelGroupId) {
        const [createdGospelGroup] = await transaction
          .insert(groups)
          .values({ kind: GroupKind.Gospel, name: '福音朋友', status: 'active' })
          .returning({ id: groups.id });

        if (!createdGospelGroup) {
          throw quickRegistrationHttpError(
            500,
            'GOSPEL_GROUP_CREATE_FAILED',
            'Gospel group could not be created',
          );
        }

        gospelGroupId = createdGospelGroup.id;
      }

      const createdPeople = await transaction
        .insert(people)
        .values(
          namesToCreate.map((displayName) => ({
            displayName,
            personType: PersonType.GospelFriend,
            ...getPinyinFields(displayName),
          })),
        )
        .returning({
          id: people.id,
          displayName: people.displayName,
          pinyinFull: people.pinyinFull,
          pinyinInitials: people.pinyinInitials,
        });

      if (createdPeople.length !== namesToCreate.length) {
        throw quickRegistrationHttpError(
          500,
          'QUICK_REG_CREATE_FAILED',
          'Not all quick registrations could be created',
        );
      }

      const today = checkedInAt.toISOString().slice(0, 10);

      await transaction.insert(groupMemberships).values(
        createdPeople.map((person) => ({
          groupId: gospelGroupId,
          personId: person.id,
          memberRole: 'member',
          validFrom: today,
          validTo: null,
        })),
      );

      await transaction
        .insert(meetingRoster)
        .values(
          createdPeople.map((person) => ({
            meetingId,
            personId: person.id,
            source: 'walk_in',
          })),
        )
        .onConflictDoNothing();

      const attendanceRows = await transaction
        .insert(attendance)
        .values(
          createdPeople.map((person) => ({
            meetingId,
            personId: person.id,
            status: AttendanceStatus.Present,
            method: AttendanceMethod.QuickRegistration,
            checkedInAt,
            recordedBy: actor.userId,
            onBehalfOf: null,
            idempotencyKey: `quick-reg:${meetingId}:${person.id}`,
          })),
        )
        .returning();

      if (attendanceRows.length !== createdPeople.length) {
        throw quickRegistrationHttpError(
          500,
          'QUICK_REG_ATTENDANCE_FAILED',
          'Not all quick-registration attendance rows could be created',
        );
      }

      const attendanceByPerson = new Map(
        attendanceRows.map((attendanceRow) => [attendanceRow.personId, attendanceRow]),
      );
      const created = createdPeople.map((person) => {
        const attendanceRow = attendanceByPerson.get(person.id);

        if (!attendanceRow || person.pinyinFull === null || person.pinyinInitials === null) {
          throw quickRegistrationHttpError(
            500,
            'QUICK_REG_CREATE_FAILED',
            'Quick-registration result could not be assembled',
          );
        }

        return {
          person: {
            id: person.id,
            displayName: person.displayName,
            personType: PersonType.GospelFriend,
            pinyinFull: person.pinyinFull,
            pinyinInitials: person.pinyinInitials,
            groupId: gospelGroupId,
          },
          attendance: toAttendance(attendanceRow),
        };
      });

      return { created, duplicates };
    });
  }
}

export class LazyDatabaseQuickRegistrationService implements QuickRegistrationService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseQuickRegistrationService | null = null;

  register(
    actor: MeetingActor,
    meetingId: UUID,
    input: QuickRegistrationInput,
  ): Promise<QuickRegistrationResult> {
    return this.getService().register(actor, meetingId, input);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseQuickRegistrationService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseQuickRegistrationService(this.connection.db);
    }

    return this.service;
  }
}
