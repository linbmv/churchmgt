import {
  ABSENCE_REMINDER_THRESHOLD,
  BIRTHDAY_REMINDER_LEAD_DAYS,
  MEETING_REMINDER_LEAD_HOURS,
  ReminderType,
  Role,
  type AbsenceReminderDto,
  type BirthdayReminderDto,
  type Meeting24hReminderDto,
  type ReminderItemDto,
  type ReminderListResponseDto,
  type UUID,
} from '@pacams/shared';
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  groupMemberships,
  groups,
  meetingRoster,
  meetings,
  meetingTargetGroups,
  people,
  personPrivate,
} from '../../db/schema';
import { DatabaseStatsService } from '../stats/service';
import type { StatsService } from '../stats/types';
import { isNotifyAdministrator, notifyLeaderGroupIds } from './access';
import type { NotifyActor, NotifyService } from './types';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const ABSENCE_LOOKBACK_DAYS = 90;

export interface UpcomingBirthday {
  date: string;
  daysUntil: number;
}

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function addUtcDays(value: Date, days: number): Date {
  return new Date(value.getTime() + days * DAY_MILLISECONDS);
}

function daysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function birthdayInYear(birthDate: string, year: number): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return null;

  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const occurrenceDay = Math.min(day, daysInUtcMonth(year, month));
  return new Date(Date.UTC(year, month - 1, occurrenceDay));
}

export function upcomingBirthday(
  birthDate: string,
  now: Date,
  leadDays = BIRTHDAY_REMINDER_LEAD_DAYS,
): UpcomingBirthday | null {
  const today = startOfUtcDay(now);
  const thisYear = birthdayInYear(birthDate, today.getUTCFullYear());
  if (!thisYear) return null;

  const occurrence = thisYear < today ? birthdayInYear(birthDate, today.getUTCFullYear() + 1) : thisYear;
  if (!occurrence) return null;

  const daysUntil = Math.round((occurrence.getTime() - today.getTime()) / DAY_MILLISECONDS);
  if (daysUntil < 0 || daysUntil > leadDays) return null;

  return { date: occurrence.toISOString().slice(0, 10), daysUntil };
}

function reminderTriggerAt(eventAt: Date, leadMilliseconds: number): string {
  return new Date(eventAt.getTime() - leadMilliseconds).toISOString();
}

function activeMembershipConditions(today: string): SQL[] {
  return [
    lte(groupMemberships.validFrom, today),
    or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today))!,
  ];
}

export class DatabaseNotifyService implements NotifyService {
  constructor(
    private readonly db: Database,
    private readonly statsService: StatsService = new DatabaseStatsService(db),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reminders(actor: NotifyActor): Promise<ReminderListResponseDto> {
    const now = this.now();
    const [birthdays, absences, upcomingMeetings] = await Promise.all([
      this.birthdayReminders(actor, now),
      this.absenceReminders(actor, now),
      this.meetingReminders(actor, now),
    ]);
    const items: ReminderItemDto[] = [...birthdays, ...absences, ...upcomingMeetings];

    items.sort(
      (left, right) =>
        left.remindAt.localeCompare(right.remindAt) || left.id.localeCompare(right.id),
    );
    return { items };
  }

  private async birthdayReminders(
    actor: NotifyActor,
    now: Date,
  ): Promise<BirthdayReminderDto[]> {
    const leaderGroupIds = notifyLeaderGroupIds(actor);
    if (!isNotifyAdministrator(actor) && leaderGroupIds.length === 0) return [];

    const today = startOfUtcDay(now).toISOString().slice(0, 10);
    const conditions: SQL[] = [
      eq(people.status, 'active'),
      isNull(people.archivedAt),
      isNotNull(personPrivate.birthDate),
      eq(groups.status, 'active'),
      ...activeMembershipConditions(today),
    ];
    if (!isNotifyAdministrator(actor)) {
      conditions.push(inArray(groupMemberships.groupId, leaderGroupIds));
    }

    const rows = await this.db
      .select({
        personId: people.id,
        displayName: people.displayName,
        birthDate: personPrivate.birthDate,
        groupId: groupMemberships.groupId,
      })
      .from(people)
      .innerJoin(personPrivate, eq(personPrivate.personId, people.id))
      .innerJoin(groupMemberships, eq(groupMemberships.personId, people.id))
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(...conditions))
      .orderBy(asc(people.displayName), asc(people.id), asc(groupMemberships.groupId));
    const byPerson = new Map<
      UUID,
      { displayName: string; birthDate: string; groupIds: UUID[] }
    >();

    for (const row of rows) {
      if (!row.birthDate) continue;
      const current = byPerson.get(row.personId);
      if (current) {
        if (!current.groupIds.includes(row.groupId)) current.groupIds.push(row.groupId);
      } else {
        byPerson.set(row.personId, {
          displayName: row.displayName,
          birthDate: row.birthDate,
          groupIds: [row.groupId],
        });
      }
    }

    return [...byPerson.entries()].flatMap(([personId, person]) => {
      const birthday = upcomingBirthday(person.birthDate, now);
      if (!birthday) return [];

      const birthdayAt = new Date(`${birthday.date}T00:00:00.000Z`);
      const dayLabel = birthday.daysUntil === 0 ? 'today' : `in ${birthday.daysUntil} day(s)`;
      return [
        {
          id: `birthday:${personId}:${birthday.date}`,
          type: ReminderType.Birthday,
          title: 'Upcoming birthday',
          message: `${person.displayName}'s birthday is ${dayLabel}`,
          remindAt: reminderTriggerAt(
            birthdayAt,
            BIRTHDAY_REMINDER_LEAD_DAYS * DAY_MILLISECONDS,
          ),
          personId,
          displayName: person.displayName,
          birthday: person.birthDate,
          daysUntil: birthday.daysUntil,
          groupIds: person.groupIds,
        },
      ];
    });
  }

  private async absenceReminders(
    actor: NotifyActor,
    now: Date,
  ): Promise<AbsenceReminderDto[]> {
    const leaderGroupIds = notifyLeaderGroupIds(actor);
    if (!isNotifyAdministrator(actor) && leaderGroupIds.length === 0) return [];

    const today = startOfUtcDay(now);
    const result = await this.statsService.consecutiveAbsences(actor, {
      from: addUtcDays(today, -ABSENCE_LOOKBACK_DAYS).toISOString().slice(0, 10),
      to: today.toISOString().slice(0, 10),
      minimum: ABSENCE_REMINDER_THRESHOLD,
    });
    const groupIdsByPerson = await this.loadPersonGroupIds(
      result.people.map((person) => person.personId),
      actor,
      today.toISOString().slice(0, 10),
    );

    return result.people.map((person) => ({
      id: `absence:${person.personId}:${person.lastMissedAt}`,
      type: ReminderType.Absence,
      title: 'Attendance care needed',
      message: `${person.displayName} has missed ${person.consecutiveAbsences} consecutive meetings`,
      remindAt: person.lastMissedAt,
      personId: person.personId,
      displayName: person.displayName,
      consecutiveAbsences: person.consecutiveAbsences,
      lastMeetingAt: person.lastMissedAt,
      groupIds: groupIdsByPerson.get(person.personId) ?? [],
    }));
  }

  private async meetingReminders(
    actor: NotifyActor,
    now: Date,
  ): Promise<Meeting24hReminderDto[]> {
    const upperBound = new Date(now.getTime() + MEETING_REMINDER_LEAD_HOURS * 60 * 60 * 1000);
    const conditions: SQL[] = [
      eq(meetings.status, 'planned'),
      gte(meetings.scheduledAt, now),
      lte(meetings.scheduledAt, upperBound),
    ];

    if (!isNotifyAdministrator(actor)) {
      const publicMeeting = inArray(meetings.rosterMode, ['all', 'open']);
      const leaderGroupIds = notifyLeaderGroupIds(actor);
      conditions.push(
        actor.roles.includes(Role.GroupLeader) && leaderGroupIds.length > 0
          ? sql`(${publicMeeting} or ${this.meetingInGroups(leaderGroupIds)})`
          : publicMeeting,
      );
    }

    const rows = await this.db
      .select({
        id: meetings.id,
        title: meetings.title,
        scheduledAt: meetings.scheduledAt,
        location: meetings.location,
      })
      .from(meetings)
      .where(and(...conditions))
      .orderBy(asc(meetings.scheduledAt), asc(meetings.id));

    return rows.map((meeting) => ({
      id: `meeting_24h:${meeting.id}:${meeting.scheduledAt.toISOString()}`,
      type: ReminderType.Meeting24h,
      title: 'Upcoming meeting',
      message: `${meeting.title} starts within 24 hours`,
      remindAt: reminderTriggerAt(
        meeting.scheduledAt,
        MEETING_REMINDER_LEAD_HOURS * 60 * 60 * 1000,
      ),
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      scheduledAt: meeting.scheduledAt.toISOString(),
      location: meeting.location,
    }));
  }

  private meetingInGroups(groupIds: readonly UUID[]): SQL {
    return sql`(
      exists (
        select 1 from ${meetingTargetGroups}
        where ${meetingTargetGroups.seriesId} = ${meetings.seriesId}
          and ${inArray(meetingTargetGroups.groupId, [...groupIds])}
      )
      or exists (
        select 1 from ${meetingRoster}
        inner join ${groupMemberships}
          on ${groupMemberships.personId} = ${meetingRoster.personId}
        where ${meetingRoster.meetingId} = ${meetings.id}
          and ${inArray(groupMemberships.groupId, [...groupIds])}
      )
    )`;
  }

  private async loadPersonGroupIds(
    personIds: readonly UUID[],
    actor: NotifyActor,
    today: string,
  ): Promise<Map<UUID, UUID[]>> {
    const result = new Map<UUID, UUID[]>();
    if (personIds.length === 0) return result;

    const conditions: SQL[] = [
      inArray(groupMemberships.personId, [...personIds]),
      eq(groups.status, 'active'),
      ...activeMembershipConditions(today),
    ];
    if (!isNotifyAdministrator(actor)) {
      conditions.push(inArray(groupMemberships.groupId, notifyLeaderGroupIds(actor)));
    }

    const rows = await this.db
      .select({ personId: groupMemberships.personId, groupId: groupMemberships.groupId })
      .from(groupMemberships)
      .innerJoin(groups, eq(groups.id, groupMemberships.groupId))
      .where(and(...conditions))
      .orderBy(asc(groupMemberships.groupId));

    for (const row of rows) {
      const groupIds = result.get(row.personId) ?? [];
      if (!groupIds.includes(row.groupId)) groupIds.push(row.groupId);
      result.set(row.personId, groupIds);
    }

    return result;
  }
}

export class LazyDatabaseNotifyService implements NotifyService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseNotifyService | null = null;

  reminders(actor: NotifyActor): Promise<ReminderListResponseDto> {
    return this.getService().reminders(actor);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseNotifyService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseNotifyService(this.connection.db);
    }

    return this.service;
  }
}
