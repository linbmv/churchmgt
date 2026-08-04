import {
  RosterMode,
  type AttendanceMethod,
  type AttendanceStatus,
  type Meeting,
  type MeetingRosterResponseDto,
  type MeetingRosterRowDto,
  type MeetingRosterSource,
  type MeetingType,
  type PersonType,
  type UUID,
} from '@pacams/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';

import type { Database } from '../../db/client';
import {
  attendance,
  groupMemberships,
  meetingRoster,
  meetings,
  meetingTargetGroups,
  people,
} from '../../db/schema';

type MeetingRow = typeof meetings.$inferSelect;

interface ExpectedRosterRow {
  personId: UUID;
  source: MeetingRosterSource;
}

export interface AttendanceHistoryItem {
  meetingId: UUID;
  meetingType: MeetingType;
  title: string;
  scheduledAt: string;
  status: AttendanceStatus;
  method: AttendanceMethod | null;
  checkedInAt: string | null;
}

export interface AttendanceHistoryResult {
  personId: UUID;
  months: number;
  from: string;
  to: string;
  items: AttendanceHistoryItem[];
  summary: {
    total: number;
    present: number;
    absent: number;
    leave: number;
    attendanceRate: number;
  };
}

function toMeeting(row: MeetingRow): Meeting {
  return {
    id: row.id,
    seriesId: row.seriesId,
    meetingType: row.meetingType as MeetingType,
    title: row.title,
    scheduledAt: row.scheduledAt.toISOString(),
    location: row.location,
    speaker: row.speaker,
    scripture: row.scripture,
    theme: row.theme,
    rosterMode: row.rosterMode as Meeting['rosterMode'],
    status: row.status as Meeting['status'],
  };
}

async function expectedRosterRows(db: Database, meeting: MeetingRow): Promise<ExpectedRosterRow[]> {
  const existing = await db
    .select({ personId: meetingRoster.personId, source: meetingRoster.source })
    .from(meetingRoster)
    .where(eq(meetingRoster.meetingId, meeting.id));

  if (existing.length > 0) {
    return existing.map((row) => ({
      personId: row.personId,
      source: row.source as MeetingRosterSource,
    }));
  }

  if (meeting.status !== 'planned') {
    return [];
  }

  if (meeting.rosterMode === RosterMode.Open || meeting.rosterMode === RosterMode.InviteList) {
    return [];
  }

  if (meeting.rosterMode === RosterMode.Groups && !meeting.seriesId) {
    return [];
  }

  if (meeting.rosterMode === RosterMode.All) {
    const personRows = await db
      .select({ personId: people.id })
      .from(people)
      .where(and(eq(people.status, 'active'), isNull(people.archivedAt)));
    return personRows.map((row) => ({ personId: row.personId, source: 'group' }));
  }

  const meetingDate = meeting.scheduledAt.toISOString().slice(0, 10);
  const personRows = await db
    .selectDistinct({ personId: groupMemberships.personId })
    .from(meetingTargetGroups)
    .innerJoin(groupMemberships, eq(groupMemberships.groupId, meetingTargetGroups.groupId))
    .innerJoin(people, eq(people.id, groupMemberships.personId))
    .where(
      and(
        eq(meetingTargetGroups.seriesId, meeting.seriesId!),
        lte(groupMemberships.validFrom, meetingDate),
        or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, meetingDate)),
        eq(people.status, 'active'),
        isNull(people.archivedAt),
      ),
    );

  return personRows.map((row) => ({ personId: row.personId, source: 'group' }));
}

export async function freezeMeetingRoster(
  db: Database,
  meeting: MeetingRow,
  now: Date,
): Promise<MeetingRow> {
  if (meeting.scheduledAt > now || meeting.status !== 'planned') {
    return meeting;
  }

  const expected = await expectedRosterRows(db, meeting);

  return db.transaction(async (transaction) => {
    if (expected.length > 0) {
      await transaction
        .insert(meetingRoster)
        .values(
          expected.map((row) => ({
            meetingId: meeting.id,
            personId: row.personId,
            source: row.source,
          })),
        )
        .onConflictDoNothing();
    }

    const [updated] = await transaction
      .update(meetings)
      .set({ status: 'ongoing' })
      .where(and(eq(meetings.id, meeting.id), eq(meetings.status, 'planned')))
      .returning();

    return updated ?? meeting;
  });
}

export async function loadMeetingRoster(
  db: Database,
  meeting: MeetingRow,
  now: Date,
): Promise<MeetingRosterResponseDto> {
  const current = await freezeMeetingRoster(db, meeting, now);
  const expected = await expectedRosterRows(db, current);
  const personIds = expected.map((row) => row.personId);

  if (personIds.length === 0) {
    return { meeting: toMeeting(current), rows: [] };
  }

  const [personRows, membershipRows] = await Promise.all([
    db
      .select({
        personId: people.id,
        displayName: people.displayName,
        personType: people.personType,
        attendanceId: attendance.id,
        attendanceStatus: attendance.status,
        attendanceMethod: attendance.method,
        checkedInAt: attendance.checkedInAt,
        recordedBy: attendance.recordedBy,
        onBehalfOf: attendance.onBehalfOf,
      })
      .from(people)
      .leftJoin(
        attendance,
        and(eq(attendance.personId, people.id), eq(attendance.meetingId, current.id)),
      )
      .where(inArray(people.id, personIds))
      .orderBy(asc(people.displayName), asc(people.id)),
    db
      .select({ personId: groupMemberships.personId, groupId: groupMemberships.groupId })
      .from(groupMemberships)
      .where(
        and(
          inArray(groupMemberships.personId, personIds),
          lte(groupMemberships.validFrom, now.toISOString().slice(0, 10)),
          or(
            isNull(groupMemberships.validTo),
            gte(groupMemberships.validTo, now.toISOString().slice(0, 10)),
          ),
        ),
      )
      .orderBy(asc(groupMemberships.groupId)),
  ]);
  const sourceByPerson = new Map(expected.map((row) => [row.personId, row.source]));
  const groupIdsByPerson = new Map<UUID, UUID[]>();

  for (const membership of membershipRows) {
    const groupIds = groupIdsByPerson.get(membership.personId) ?? [];
    groupIds.push(membership.groupId);
    groupIdsByPerson.set(membership.personId, groupIds);
  }

  const rows: MeetingRosterRowDto[] = personRows.map((row) => ({
    personId: row.personId,
    displayName: row.displayName,
    personType: row.personType as PersonType,
    groupIds: groupIdsByPerson.get(row.personId) ?? [],
    source: sourceByPerson.get(row.personId) ?? 'group',
    attendanceId: row.attendanceId,
    attendanceStatus: row.attendanceStatus as AttendanceStatus | null,
    attendanceMethod: row.attendanceMethod as AttendanceMethod | null,
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    recordedBy: row.recordedBy,
    onBehalfOf: row.onBehalfOf,
  }));

  return { meeting: toMeeting(current), rows };
}

export async function loadAttendanceHistory(
  db: Database,
  personId: UUID,
  months: number,
  now: Date,
): Promise<AttendanceHistoryResult> {
  const from = new Date(now);
  from.setUTCMonth(from.getUTCMonth() - months);

  const rows = await db
    .select({
      meetingId: meetings.id,
      meetingType: meetings.meetingType,
      title: meetings.title,
      scheduledAt: meetings.scheduledAt,
      attendanceStatus: attendance.status,
      attendanceMethod: attendance.method,
      checkedInAt: attendance.checkedInAt,
    })
    .from(meetings)
    .leftJoin(
      attendance,
      and(eq(attendance.meetingId, meetings.id), eq(attendance.personId, personId)),
    )
    .where(
      and(
        gte(meetings.scheduledAt, from),
        lte(meetings.scheduledAt, now),
        ne(meetings.status, 'cancelled'),
        or(
          sql`${attendance.personId} is not null`,
          sql`exists (
            select 1 from ${meetingRoster}
            where ${meetingRoster.meetingId} = ${meetings.id}
              and ${meetingRoster.personId} = ${personId}
          )`,
        ),
      ),
    )
    .orderBy(desc(meetings.scheduledAt), asc(meetings.id));
  const items: AttendanceHistoryItem[] = rows.map((row) => ({
    meetingId: row.meetingId,
    meetingType: row.meetingType as MeetingType,
    title: row.title,
    scheduledAt: row.scheduledAt.toISOString(),
    status: (row.attendanceStatus ?? 'absent') as AttendanceStatus,
    method: row.attendanceMethod as AttendanceMethod | null,
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
  }));
  const present = items.filter((item) => item.status === 'present').length;
  const leave = items.filter((item) => item.status === 'leave').length;
  const absent = items.length - present - leave;

  return {
    personId,
    months,
    from: from.toISOString(),
    to: now.toISOString(),
    items,
    summary: {
      total: items.length,
      present,
      absent,
      leave,
      attendanceRate: items.length === 0 ? 0 : Math.round((present / items.length) * 10000) / 100,
    },
  };
}
