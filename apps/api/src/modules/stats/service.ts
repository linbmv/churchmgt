import {
  type AttendanceStatus,
  type AttendanceTrendStatsDto,
  type ISODate,
  type MeetingStatus,
  type UUID,
} from '@pacams/shared';
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  attendance,
  groupMemberships,
  groups,
  meetingRoster,
  meetings,
  people,
} from '../../db/schema';
import { isStatsAdministrator, resolveStatsGroupScope } from './access';
import {
  calculateAttendanceTrend,
  calculateConsecutiveAbsences,
  calculateGroupComparison,
  personalAttendanceHistory,
  summarizeAttendance,
} from './calculations';
import type {
  AttendanceFact,
  AttendanceStatsQuery,
  ConsecutiveAbsenceList,
  ConsecutiveAbsenceQuery,
  GroupAttendanceComparison,
  GroupAttendanceFact,
  PersonalAttendanceStats,
  StatsActor,
  StatsService,
} from './types';

interface DateRange {
  from: Date;
  toExclusive: Date;
}

export function statsHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function parseIsoDate(value: ISODate, field: string): Date {
  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw statsHttpError(400, 'INVALID_STATS_DATE', `${field} must be a valid ISO date`);
  }

  return parsed;
}

function dateRange(query: AttendanceStatsQuery): DateRange {
  const from = parseIsoDate(query.from, 'from');
  const to = parseIsoDate(query.to, 'to');

  if (from > to) {
    throw statsHttpError(400, 'INVALID_STATS_RANGE', 'from must not be after to');
  }

  const toExclusive = new Date(to);
  toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  return { from, toExclusive };
}

function toAttendanceFact(row: {
  meetingId: UUID;
  meetingTitle: string;
  meetingStatus: string;
  scheduledAt: Date;
  personId: UUID;
  displayName: string;
  attendanceStatus: string | null;
}): AttendanceFact {
  return {
    meetingId: row.meetingId,
    meetingTitle: row.meetingTitle,
    meetingStatus: row.meetingStatus as MeetingStatus,
    scheduledAt: row.scheduledAt.toISOString(),
    personId: row.personId,
    displayName: row.displayName,
    attendanceStatus: row.attendanceStatus as AttendanceStatus | null,
    expected: true,
  };
}

export class DatabaseStatsService implements StatsService {
  constructor(private readonly db: Database) {}

  async attendanceTrend(
    actor: StatsActor,
    query: AttendanceStatsQuery,
  ): Promise<AttendanceTrendStatsDto> {
    const scope = resolveStatsGroupScope(actor, query.group);
    const facts = await this.loadAttendanceFacts(query, scope);
    return calculateAttendanceTrend(facts, query.from, query.to);
  }

  async groupComparison(
    actor: StatsActor,
    query: AttendanceStatsQuery,
  ): Promise<GroupAttendanceComparison> {
    const scope = resolveStatsGroupScope(actor, query.group);
    const groupConditions: SQL[] = [eq(groups.status, 'active')];
    if (scope) groupConditions.push(inArray(groups.id, scope));

    const groupRows = await this.db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .where(and(...groupConditions))
      .orderBy(asc(groups.name), asc(groups.id));
    const groupIds = groupRows.map((group) => group.id);

    if (groupIds.length === 0) {
      return { from: query.from, to: query.to, groups: [] };
    }

    const range = dateRange(query);
    const conditions = this.baseConditions(query, range);
    conditions.push(inArray(groupMemberships.groupId, groupIds));
    const rows = await this.db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        meetingId: meetings.id,
        meetingTitle: meetings.title,
        meetingStatus: meetings.status,
        scheduledAt: meetings.scheduledAt,
        personId: people.id,
        displayName: people.displayName,
        attendanceStatus: attendance.status,
      })
      .from(meetingRoster)
      .innerJoin(meetings, eq(meetings.id, meetingRoster.meetingId))
      .innerJoin(people, eq(people.id, meetingRoster.personId))
      .innerJoin(
        groupMemberships,
        sql`${groupMemberships.personId} = ${meetingRoster.personId}
          and ${groupMemberships.validFrom} <= (${meetings.scheduledAt} at time zone 'UTC')::date
          and (${groupMemberships.validTo} is null
            or ${groupMemberships.validTo} >= (${meetings.scheduledAt} at time zone 'UTC')::date)`,
      )
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .leftJoin(
        attendance,
        and(
          eq(attendance.meetingId, meetingRoster.meetingId),
          eq(attendance.personId, meetingRoster.personId),
        ),
      )
      .where(and(...conditions));
    const facts = rows.map<GroupAttendanceFact>((row) => ({
      ...toAttendanceFact(row),
      groupId: row.groupId,
      groupName: row.groupName,
    }));

    return {
      from: query.from,
      to: query.to,
      groups: calculateGroupComparison(facts, groupRows),
    };
  }

  async personalAttendance(
    actor: StatsActor,
    personId: UUID,
    query: AttendanceStatsQuery,
  ): Promise<PersonalAttendanceStats> {
    const scope = resolveStatsGroupScope(actor, query.group);
    const [person] = await this.db
      .select({ id: people.id, displayName: people.displayName })
      .from(people)
      .where(and(eq(people.id, personId), eq(people.status, 'active'), isNull(people.archivedAt)))
      .limit(1);

    if (!person) {
      throw statsHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }

    if (!isStatsAdministrator(actor)) {
      await this.requirePersonInScope(personId, scope!, query);
    }

    const facts = await this.loadAttendanceFacts(query, scope, personId);
    return {
      from: query.from,
      to: query.to,
      personId: person.id,
      displayName: person.displayName,
      ...summarizeAttendance(facts),
      history: personalAttendanceHistory(facts),
    };
  }

  async consecutiveAbsences(
    actor: StatsActor,
    query: ConsecutiveAbsenceQuery,
  ): Promise<ConsecutiveAbsenceList> {
    const scope = resolveStatsGroupScope(actor, query.group);
    const minimum = Math.max(2, Math.trunc(query.minimum ?? 2));
    const facts = await this.loadAttendanceFacts(query, scope, undefined, true);

    return {
      from: query.from,
      to: query.to,
      minimum,
      people: calculateConsecutiveAbsences(facts, minimum),
    };
  }

  private async loadAttendanceFacts(
    query: AttendanceStatsQuery,
    groupIds: readonly UUID[] | null,
    personId?: UUID,
    activePeopleOnly = false,
  ): Promise<AttendanceFact[]> {
    const range = dateRange(query);
    const conditions = this.baseConditions(query, range);

    if (personId) conditions.push(eq(meetingRoster.personId, personId));
    if (groupIds) conditions.push(this.personInGroups(groupIds));
    if (activePeopleOnly) {
      conditions.push(eq(people.status, 'active'), isNull(people.archivedAt));
    }

    const rows = await this.db
      .select({
        meetingId: meetings.id,
        meetingTitle: meetings.title,
        meetingStatus: meetings.status,
        scheduledAt: meetings.scheduledAt,
        personId: people.id,
        displayName: people.displayName,
        attendanceStatus: attendance.status,
      })
      .from(meetingRoster)
      .innerJoin(meetings, eq(meetings.id, meetingRoster.meetingId))
      .innerJoin(people, eq(people.id, meetingRoster.personId))
      .leftJoin(
        attendance,
        and(
          eq(attendance.meetingId, meetingRoster.meetingId),
          eq(attendance.personId, meetingRoster.personId),
        ),
      )
      .where(and(...conditions));

    return rows.map(toAttendanceFact);
  }

  private baseConditions(query: AttendanceStatsQuery, range: DateRange): SQL[] {
    const conditions: SQL[] = [
      eq(meetings.status, 'done'),
      gte(meetings.scheduledAt, range.from),
      lt(meetings.scheduledAt, range.toExclusive),
    ];
    if (query.type) conditions.push(eq(meetings.meetingType, query.type));
    return conditions;
  }

  private personInGroups(groupIds: readonly UUID[]): SQL {
    if (groupIds.length === 0) return sql`false`;

    return sql`exists (
      select 1 from ${groupMemberships}
      where ${groupMemberships.personId} = ${meetingRoster.personId}
        and ${inArray(groupMemberships.groupId, [...groupIds])}
        and ${groupMemberships.validFrom} <= (${meetings.scheduledAt} at time zone 'UTC')::date
        and (${groupMemberships.validTo} is null
          or ${groupMemberships.validTo} >= (${meetings.scheduledAt} at time zone 'UTC')::date)
    )`;
  }

  private async requirePersonInScope(
    personId: UUID,
    groupIds: readonly UUID[],
    query: AttendanceStatsQuery,
  ): Promise<void> {
    const [membership] = await this.db
      .select({ personId: groupMemberships.personId })
      .from(groupMemberships)
      .where(
        and(
          eq(groupMemberships.personId, personId),
          inArray(groupMemberships.groupId, [...groupIds]),
          lte(groupMemberships.validFrom, query.to),
          or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, query.from)),
        ),
      )
      .limit(1);

    if (!membership) {
      throw statsHttpError(404, 'PERSON_NOT_FOUND', 'Person not found');
    }
  }
}

export class LazyDatabaseStatsService implements StatsService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseStatsService | null = null;

  attendanceTrend(
    actor: StatsActor,
    query: AttendanceStatsQuery,
  ): Promise<AttendanceTrendStatsDto> {
    return this.getService().attendanceTrend(actor, query);
  }

  groupComparison(
    actor: StatsActor,
    query: AttendanceStatsQuery,
  ): Promise<GroupAttendanceComparison> {
    return this.getService().groupComparison(actor, query);
  }

  personalAttendance(
    actor: StatsActor,
    personId: UUID,
    query: AttendanceStatsQuery,
  ): Promise<PersonalAttendanceStats> {
    return this.getService().personalAttendance(actor, personId, query);
  }

  consecutiveAbsences(
    actor: StatsActor,
    query: ConsecutiveAbsenceQuery,
  ): Promise<ConsecutiveAbsenceList> {
    return this.getService().consecutiveAbsences(actor, query);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseStatsService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseStatsService(this.connection.db);
    }

    return this.service;
  }
}
