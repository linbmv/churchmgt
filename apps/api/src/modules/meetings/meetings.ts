import {
  RosterMode,
  Role,
  type Meeting,
  type MeetingRosterResponseDto,
  type MeetingStatus,
  type MeetingType,
  type Role as RoleType,
  type UUID,
} from '@pacams/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  attendance,
  groupMemberships,
  groups,
  meetingRoster,
  meetingSeries,
  meetings as meetingTable,
  meetingTargetGroups,
  people,
} from '../../db/schema';
import {
  generateSeriesMeetingDrafts,
  normalizeRecurrence,
  normalizeSeriesName,
  seriesHttpError,
  toMeetingRecurrence,
  type CreateMeetingSeriesInput,
  type MeetingSeriesRecord,
  type StoredMeetingRecurrence,
  type UpdateMeetingSeriesInput,
} from './series';
import { loadAttendanceHistory, loadMeetingRoster, type AttendanceHistoryResult } from './roster';

export interface MeetingActorAssignment {
  role: RoleType;
  scopeType: string | null;
  scopeId: UUID | null;
}

export interface MeetingActor {
  userId: UUID;
  personId: UUID;
  roles: RoleType[];
  assignments: MeetingActorAssignment[];
}

export interface MeetingSeriesResult {
  series: MeetingSeriesRecord;
  meetings: Meeting[];
}

export interface CreateMeetingInput {
  meetingType: MeetingType;
  title: string;
  scheduledAt: string;
  location?: string | null;
  speaker?: string | null;
  scripture?: string | null;
  theme?: string | null;
  rosterMode: Meeting['rosterMode'];
  targetGroupIds?: UUID[];
  inviteeIds?: UUID[];
}

export interface UpdateMeetingInput {
  meetingType?: MeetingType;
  title?: string;
  scheduledAt?: string;
  location?: string | null;
  speaker?: string | null;
  scripture?: string | null;
  theme?: string | null;
  rosterMode?: Meeting['rosterMode'];
  status?: MeetingStatus;
  targetGroupIds?: UUID[];
  inviteeIds?: UUID[];
}

export interface MeetingListQuery {
  from?: string;
  to?: string;
  type?: MeetingType;
  group?: UUID;
  speaker?: string;
  page?: number;
  pageSize?: number;
}

export interface MeetingListItem extends Meeting {
  rosterCount: number;
  presentCount: number;
}

export interface MeetingListResult {
  items: MeetingListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface MeetingsService {
  listSeries(actor: MeetingActor): Promise<MeetingSeriesRecord[]>;
  getSeries(actor: MeetingActor, id: UUID): Promise<MeetingSeriesRecord>;
  createSeries(actor: MeetingActor, input: CreateMeetingSeriesInput): Promise<MeetingSeriesResult>;
  updateSeries(
    actor: MeetingActor,
    id: UUID,
    input: UpdateMeetingSeriesInput,
  ): Promise<MeetingSeriesResult>;
  getMeeting(actor: MeetingActor, id: UUID): Promise<Meeting>;
  createMeeting(actor: MeetingActor, input: CreateMeetingInput): Promise<Meeting>;
  updateMeeting(actor: MeetingActor, id: UUID, input: UpdateMeetingInput): Promise<Meeting>;
  removeMeeting(actor: MeetingActor, id: UUID): Promise<void>;
  listMeetings(actor: MeetingActor, query: MeetingListQuery): Promise<MeetingListResult>;
  getRoster(actor: MeetingActor, id: UUID): Promise<MeetingRosterResponseDto>;
  getAttendanceHistory(
    actor: MeetingActor,
    personId: UUID,
    months: number,
  ): Promise<AttendanceHistoryResult>;
}

function uniqueIds(ids: readonly UUID[] | undefined): UUID[] {
  return [...new Set(ids ?? [])];
}

function storedRecurrenceFromRow(
  recurrence: typeof meetingSeries.$inferSelect.recurrence,
): StoredMeetingRecurrence {
  if (recurrence.day === undefined) {
    throw seriesHttpError(500, 'INVALID_STORED_RECURRENCE', 'Stored recurrence day is missing');
  }

  return {
    freq: recurrence.freq,
    ...(recurrence.interval === undefined ? {} : { interval: recurrence.interval }),
    day: recurrence.day,
    time: recurrence.time,
  };
}

export function toMeeting(row: typeof meetingTable.$inferSelect): Meeting {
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

function normalizeRequiredText(value: string, code: string, message: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw seriesHttpError(400, code, message);
  }

  return normalized;
}

function normalizeNullableText(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function parseScheduledAt(value: string): Date {
  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw seriesHttpError(400, 'INVALID_SCHEDULED_AT', 'Meeting scheduledAt is invalid');
  }

  return parsed;
}

function parseQueryDate(value: string, endOfDay: boolean): Date {
  const parsed = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw seriesHttpError(400, 'INVALID_DATE_RANGE', 'Meeting date range is invalid');
  }

  return parsed;
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export function validateRosterInput(
  meetingType: MeetingType,
  rosterMode: Meeting['rosterMode'],
  targetGroupIds: readonly UUID[],
  inviteeIds: readonly UUID[],
  hasExistingRoster = false,
): void {
  if (meetingType === 'gospel') {
    if (rosterMode !== RosterMode.InviteList && rosterMode !== RosterMode.Open) {
      throw seriesHttpError(
        400,
        'INVALID_GOSPEL_ROSTER_MODE',
        'Gospel meetings require invite_list or open roster mode',
      );
    }
  } else if (rosterMode === RosterMode.InviteList || rosterMode === RosterMode.Open) {
    throw seriesHttpError(
      400,
      'INVALID_ROSTER_MODE',
      'invite_list and open roster modes are only available for gospel meetings',
    );
  }

  if (rosterMode === RosterMode.Groups && targetGroupIds.length === 0 && !hasExistingRoster) {
    throw seriesHttpError(
      400,
      'TARGET_GROUPS_REQUIRED',
      'Group roster mode requires at least one target group',
    );
  }

  if (rosterMode === RosterMode.InviteList && inviteeIds.length === 0 && !hasExistingRoster) {
    throw seriesHttpError(
      400,
      'INVITEE_LIST_REQUIRED',
      'Invite-list meetings require at least one invitee',
    );
  }

  if (rosterMode !== RosterMode.Groups && targetGroupIds.length > 0) {
    throw seriesHttpError(
      400,
      'UNEXPECTED_TARGET_GROUPS',
      'Target groups are only valid for group roster mode',
    );
  }

  if (rosterMode !== RosterMode.InviteList && inviteeIds.length > 0) {
    throw seriesHttpError(
      400,
      'UNEXPECTED_INVITEES',
      'Invitees are only valid for invite-list roster mode',
    );
  }
}

export function isMeetingAdministrator(actor: MeetingActor): boolean {
  return actor.roles.includes(Role.SuperAdmin) || actor.roles.includes(Role.Admin);
}

export function meetingActorGroupIds(actor: MeetingActor): UUID[] {
  return [
    ...new Set(
      actor.assignments.flatMap((assignment) =>
        assignment.role === Role.GroupLeader &&
        assignment.scopeType === 'group' &&
        assignment.scopeId
          ? [assignment.scopeId]
          : [],
      ),
    ),
  ];
}

export function canManageTargetGroups(
  actor: MeetingActor,
  targetGroupIds: readonly UUID[],
): boolean {
  if (isMeetingAdministrator(actor)) {
    return true;
  }

  if (!actor.roles.includes(Role.GroupLeader) || targetGroupIds.length === 0) {
    return false;
  }

  const allowedGroupIds = new Set(meetingActorGroupIds(actor));
  return targetGroupIds.every((groupId) => allowedGroupIds.has(groupId));
}

export class DatabaseMeetingsService implements MeetingsService {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listSeries(actor: MeetingActor): Promise<MeetingSeriesRecord[]> {
    const conditions: SQL[] = [];

    if (!isMeetingAdministrator(actor)) {
      conditions.push(eq(meetingSeries.active, true));
      const groupIds = meetingActorGroupIds(actor);
      const isPublic = sql`not exists (
        select 1 from ${meetingTargetGroups}
        where ${meetingTargetGroups.seriesId} = ${meetingSeries.id}
      )`;

      if (actor.roles.includes(Role.GroupLeader) && groupIds.length > 0) {
        conditions.push(
          sql`(${isPublic} or exists (
            select 1 from ${meetingTargetGroups}
            where ${meetingTargetGroups.seriesId} = ${meetingSeries.id}
              and ${inArray(meetingTargetGroups.groupId, groupIds)}
          ))`,
        );
      } else {
        conditions.push(isPublic);
      }
    }

    const rows = await this.db
      .select()
      .from(meetingSeries)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(meetingSeries.name), asc(meetingSeries.id));
    const targetGroupsBySeries = await this.loadTargetGroups(rows.map((row) => row.id));

    return rows.map((row) => this.toSeries(row, targetGroupsBySeries.get(row.id) ?? []));
  }

  async getSeries(actor: MeetingActor, id: UUID): Promise<MeetingSeriesRecord> {
    const series = await this.loadSeries(id);

    if (!this.canReadSeries(actor, series)) {
      throw seriesHttpError(403, 'MEETING_SERIES_FORBIDDEN', 'Meeting series is not accessible');
    }

    return series;
  }

  async createSeries(
    actor: MeetingActor,
    input: CreateMeetingSeriesInput,
  ): Promise<MeetingSeriesResult> {
    const name = normalizeSeriesName(input.name);
    const recurrence = normalizeRecurrence(input.recurrence);
    const targetGroupIds = uniqueIds(input.targetGroupIds);

    if (!canManageTargetGroups(actor, targetGroupIds) && !isMeetingAdministrator(actor)) {
      throw seriesHttpError(
        403,
        'MEETING_SERIES_FORBIDDEN',
        'Group leaders can only create series for their assigned groups',
      );
    }

    await this.assertGroupsExist(targetGroupIds);

    return this.db.transaction(async (transaction) => {
      const [created] = await transaction
        .insert(meetingSeries)
        .values({
          name,
          meetingType: input.meetingType,
          recurrence,
          location: input.location?.trim() || null,
          active: input.active ?? true,
        })
        .returning();

      if (!created) {
        throw seriesHttpError(
          500,
          'MEETING_SERIES_CREATE_FAILED',
          'Meeting series could not be created',
        );
      }

      if (targetGroupIds.length > 0) {
        await transaction.insert(meetingTargetGroups).values(
          targetGroupIds.map((groupId) => ({
            seriesId: created.id,
            groupId,
          })),
        );
      }

      const series = this.toSeries(created, targetGroupIds);
      const drafts = series.active ? generateSeriesMeetingDrafts(series, this.now()) : [];
      const generated =
        drafts.length === 0
          ? []
          : await transaction.insert(meetingTable).values(drafts).returning();

      return {
        series,
        meetings: generated.map(toMeeting),
      };
    });
  }

  async updateSeries(
    actor: MeetingActor,
    id: UUID,
    input: UpdateMeetingSeriesInput,
  ): Promise<MeetingSeriesResult> {
    const current = await this.loadSeries(id);

    if (!canManageTargetGroups(actor, current.targetGroupIds)) {
      throw seriesHttpError(
        403,
        'MEETING_SERIES_FORBIDDEN',
        'Meeting series is outside the assigned groups',
      );
    }

    const targetGroupIds =
      input.targetGroupIds === undefined ? current.targetGroupIds : uniqueIds(input.targetGroupIds);

    if (!canManageTargetGroups(actor, targetGroupIds)) {
      throw seriesHttpError(
        403,
        'MEETING_SERIES_FORBIDDEN',
        'Group leaders can only target their assigned groups',
      );
    }

    await this.assertGroupsExist(targetGroupIds);

    const name = input.name === undefined ? current.name : normalizeSeriesName(input.name);
    const recurrence =
      input.recurrence === undefined
        ? normalizeRecurrence(current.recurrence)
        : normalizeRecurrence(input.recurrence);
    const location =
      input.location === undefined ? current.location : input.location?.trim() || null;
    const updatedSeries: MeetingSeriesRecord = {
      id,
      name,
      meetingType: input.meetingType ?? current.meetingType,
      recurrence:
        input.recurrence === undefined ? current.recurrence : toMeetingRecurrence(recurrence),
      location,
      targetGroupIds,
      active: input.active ?? current.active,
    };

    return this.db.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(meetingSeries)
        .set({
          name: updatedSeries.name,
          meetingType: updatedSeries.meetingType,
          recurrence,
          location: updatedSeries.location,
          active: updatedSeries.active,
        })
        .where(eq(meetingSeries.id, id))
        .returning();

      if (!updated) {
        throw seriesHttpError(404, 'MEETING_SERIES_NOT_FOUND', 'Meeting series not found');
      }

      if (input.targetGroupIds !== undefined) {
        await transaction.delete(meetingTargetGroups).where(eq(meetingTargetGroups.seriesId, id));

        if (targetGroupIds.length > 0) {
          await transaction.insert(meetingTargetGroups).values(
            targetGroupIds.map((groupId) => ({
              seriesId: id,
              groupId,
            })),
          );
        }
      }

      let futureMeetings: (typeof meetingTable.$inferSelect)[] = [];

      if (input.syncFutureMeetings) {
        const now = this.now();
        const regenerate =
          input.recurrence !== undefined ||
          (input.active !== undefined && input.active !== current.active);

        if (regenerate) {
          await transaction
            .delete(meetingTable)
            .where(
              and(
                eq(meetingTable.seriesId, id),
                eq(meetingTable.status, 'planned'),
                gte(meetingTable.scheduledAt, now),
              ),
            );

          const drafts = updatedSeries.active
            ? generateSeriesMeetingDrafts(updatedSeries, now)
            : [];
          futureMeetings =
            drafts.length === 0
              ? []
              : await transaction.insert(meetingTable).values(drafts).returning();
        } else {
          futureMeetings = await transaction
            .update(meetingTable)
            .set({
              meetingType: updatedSeries.meetingType,
              title: updatedSeries.name,
              location: updatedSeries.location,
              rosterMode: targetGroupIds.length > 0 ? 'groups' : 'all',
            })
            .where(
              and(
                eq(meetingTable.seriesId, id),
                eq(meetingTable.status, 'planned'),
                gte(meetingTable.scheduledAt, now),
              ),
            )
            .returning();

          if (input.targetGroupIds !== undefined && futureMeetings.length > 0) {
            await transaction.delete(meetingRoster).where(
              inArray(
                meetingRoster.meetingId,
                futureMeetings.map((meeting) => meeting.id),
              ),
            );
          }
        }
      }

      return {
        series: this.toSeries(updated, targetGroupIds),
        meetings: futureMeetings.map(toMeeting),
      };
    });
  }

  async getMeeting(actor: MeetingActor, id: UUID): Promise<Meeting> {
    const meeting = await this.loadMeeting(id);

    if (!(await this.canReadMeeting(actor, meeting))) {
      throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Meeting is not accessible');
    }

    return toMeeting(meeting);
  }

  async getRoster(actor: MeetingActor, id: UUID): Promise<MeetingRosterResponseDto> {
    const meeting = await this.loadMeeting(id);

    if (!(await this.canManageMeeting(actor, meeting))) {
      throw seriesHttpError(403, 'MEETING_ROSTER_FORBIDDEN', 'Meeting roster is not accessible');
    }

    return loadMeetingRoster(this.db, meeting, this.now());
  }

  async getAttendanceHistory(
    actor: MeetingActor,
    personId: UUID,
    months: number,
  ): Promise<AttendanceHistoryResult> {
    if (!Number.isInteger(months) || months < 1 || months > 60) {
      throw seriesHttpError(400, 'INVALID_ATTENDANCE_MONTHS', 'Months must be between 1 and 60');
    }

    await this.assertPeopleExist([personId]);

    if (!isMeetingAdministrator(actor) && actor.personId !== personId) {
      if (!actor.roles.includes(Role.GroupLeader)) {
        throw seriesHttpError(
          403,
          'ATTENDANCE_HISTORY_FORBIDDEN',
          'Attendance history is not accessible',
        );
      }

      await this.assertPeopleInActorGroups(actor, [personId]);
    }

    return loadAttendanceHistory(this.db, personId, months, this.now());
  }

  async listMeetings(actor: MeetingActor, query: MeetingListQuery): Promise<MeetingListResult> {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(query.pageSize ?? 20)));
    const now = this.now();
    const from = query.from ? parseQueryDate(query.from, false) : null;
    const to = query.to ? parseQueryDate(query.to, true) : null;

    if (from && to && from > to) {
      throw seriesHttpError(400, 'INVALID_DATE_RANGE', 'Meeting from date must not exceed to date');
    }

    const conditions: SQL[] = [];

    if (from) {
      conditions.push(gte(meetingTable.scheduledAt, from));
    }

    if (to) {
      conditions.push(lte(meetingTable.scheduledAt, to));
    }

    if (!from && !to) {
      conditions.push(gte(meetingTable.scheduledAt, now));
    }

    if (query.type) {
      conditions.push(eq(meetingTable.meetingType, query.type));
    }

    if (query.group) {
      conditions.push(this.meetingGroupCondition([query.group]));
    }

    const speaker = query.speaker?.trim();
    if (speaker) {
      conditions.push(ilike(meetingTable.speaker, `%${escapeLike(speaker)}%`));
    }

    const visibility = this.meetingVisibilityCondition(actor);
    if (visibility) {
      conditions.push(visibility);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const descending = Boolean(to && to < now && !from);
    const [totalRows, rows] = await Promise.all([
      this.db.select({ value: count() }).from(meetingTable).where(where),
      this.db
        .select()
        .from(meetingTable)
        .where(where)
        .orderBy(
          descending ? desc(meetingTable.scheduledAt) : asc(meetingTable.scheduledAt),
          asc(meetingTable.id),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);
    const meetingIds = rows.map((row) => row.id);
    const [rosterCounts, presentCounts] =
      meetingIds.length === 0
        ? [[], []]
        : await Promise.all([
            this.db
              .select({ meetingId: meetingRoster.meetingId, value: count() })
              .from(meetingRoster)
              .where(inArray(meetingRoster.meetingId, meetingIds))
              .groupBy(meetingRoster.meetingId),
            this.db
              .select({ meetingId: attendance.meetingId, value: count() })
              .from(attendance)
              .where(
                and(inArray(attendance.meetingId, meetingIds), eq(attendance.status, 'present')),
              )
              .groupBy(attendance.meetingId),
          ]);
    const rosterCountByMeeting = new Map(
      rosterCounts.map((row) => [row.meetingId, Number(row.value)]),
    );
    const presentCountByMeeting = new Map(
      presentCounts.map((row) => [row.meetingId, Number(row.value)]),
    );
    const total = Number(totalRows[0]?.value ?? 0);

    return {
      items: rows.map((row) => ({
        ...toMeeting(row),
        rosterCount: rosterCountByMeeting.get(row.id) ?? 0,
        presentCount: presentCountByMeeting.get(row.id) ?? 0,
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      },
    };
  }

  async createMeeting(actor: MeetingActor, input: CreateMeetingInput): Promise<Meeting> {
    const targetGroupIds = uniqueIds(input.targetGroupIds);
    const inviteeIds = uniqueIds(input.inviteeIds);
    const title = normalizeRequiredText(
      input.title,
      'INVALID_MEETING_TITLE',
      'Meeting title is required',
    );
    const scheduledAt = parseScheduledAt(input.scheduledAt);

    validateRosterInput(input.meetingType, input.rosterMode, targetGroupIds, inviteeIds);
    await Promise.all([this.assertGroupsExist(targetGroupIds), this.assertPeopleExist(inviteeIds)]);

    if (!isMeetingAdministrator(actor)) {
      if (!actor.roles.includes(Role.GroupLeader)) {
        throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Meeting creation is not allowed');
      }

      if (input.rosterMode === RosterMode.Groups) {
        if (!canManageTargetGroups(actor, targetGroupIds)) {
          throw seriesHttpError(
            403,
            'MEETING_FORBIDDEN',
            'Group leaders can only create meetings for their assigned groups',
          );
        }
      } else if (input.rosterMode === RosterMode.InviteList) {
        await this.assertPeopleInActorGroups(actor, inviteeIds);
      } else {
        throw seriesHttpError(
          403,
          'MEETING_FORBIDDEN',
          'Group leaders cannot create public meetings',
        );
      }
    }

    const rosterPersonIds =
      input.rosterMode === RosterMode.Groups
        ? await this.memberIdsForGroups(targetGroupIds, scheduledAt)
        : inviteeIds;

    return this.db.transaction(async (transaction) => {
      const [created] = await transaction
        .insert(meetingTable)
        .values({
          seriesId: null,
          meetingType: input.meetingType,
          title,
          scheduledAt,
          location: normalizeNullableText(input.location),
          speaker: normalizeNullableText(input.speaker),
          scripture: normalizeNullableText(input.scripture),
          theme: normalizeNullableText(input.theme),
          rosterMode: input.rosterMode,
          status: 'planned',
        })
        .returning();

      if (!created) {
        throw seriesHttpError(500, 'MEETING_CREATE_FAILED', 'Meeting could not be created');
      }

      if (rosterPersonIds.length > 0) {
        await transaction.insert(meetingRoster).values(
          rosterPersonIds.map((personId) => ({
            meetingId: created.id,
            personId,
            source:
              input.rosterMode === RosterMode.InviteList
                ? ('invited' as const)
                : ('group' as const),
          })),
        );
      }

      return toMeeting(created);
    });
  }

  async updateMeeting(actor: MeetingActor, id: UUID, input: UpdateMeetingInput): Promise<Meeting> {
    const current = await this.loadMeeting(id);

    if (!(await this.canManageMeeting(actor, current))) {
      throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Meeting is outside the assigned groups');
    }

    if (
      current.seriesId &&
      (input.rosterMode !== undefined ||
        input.targetGroupIds !== undefined ||
        input.inviteeIds !== undefined)
    ) {
      throw seriesHttpError(
        400,
        'SERIES_MEETING_ROSTER_MANAGED',
        'A series meeting roster is managed by its series',
      );
    }

    const targetGroupIds = uniqueIds(input.targetGroupIds);
    const inviteeIds = uniqueIds(input.inviteeIds);
    const meetingType = input.meetingType ?? (current.meetingType as MeetingType);
    const rosterMode = input.rosterMode ?? (current.rosterMode as Meeting['rosterMode']);
    const keepsExistingRoster =
      input.rosterMode === undefined &&
      input.targetGroupIds === undefined &&
      input.inviteeIds === undefined;

    if (!current.seriesId || input.meetingType !== undefined) {
      validateRosterInput(meetingType, rosterMode, targetGroupIds, inviteeIds, keepsExistingRoster);
    }

    await Promise.all([this.assertGroupsExist(targetGroupIds), this.assertPeopleExist(inviteeIds)]);

    if (!isMeetingAdministrator(actor)) {
      if (targetGroupIds.length > 0 && !canManageTargetGroups(actor, targetGroupIds)) {
        throw seriesHttpError(
          403,
          'MEETING_FORBIDDEN',
          'Group leaders can only target their assigned groups',
        );
      }

      if (inviteeIds.length > 0) {
        await this.assertPeopleInActorGroups(actor, inviteeIds);
      }

      if (
        input.rosterMode !== undefined &&
        (rosterMode === RosterMode.All || rosterMode === RosterMode.Open)
      ) {
        throw seriesHttpError(
          403,
          'MEETING_FORBIDDEN',
          'Group leaders cannot convert meetings to public meetings',
        );
      }
    }

    const scheduledAt =
      input.scheduledAt === undefined ? current.scheduledAt : parseScheduledAt(input.scheduledAt);
    const replaceRoster =
      !current.seriesId &&
      (input.rosterMode !== undefined ||
        input.targetGroupIds !== undefined ||
        input.inviteeIds !== undefined);
    let replacementRosterIds: UUID[] = [];

    if (replaceRoster) {
      if (rosterMode === RosterMode.Groups) {
        replacementRosterIds =
          input.targetGroupIds === undefined
            ? await this.loadRosterPersonIds(id)
            : await this.memberIdsForGroups(targetGroupIds, scheduledAt);
      } else if (rosterMode === RosterMode.InviteList) {
        replacementRosterIds =
          input.inviteeIds === undefined ? await this.loadRosterPersonIds(id) : inviteeIds;
      }
    }

    const title =
      input.title === undefined
        ? current.title
        : normalizeRequiredText(input.title, 'INVALID_MEETING_TITLE', 'Meeting title is required');

    return this.db.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(meetingTable)
        .set({
          meetingType,
          title,
          scheduledAt,
          location:
            input.location === undefined ? current.location : normalizeNullableText(input.location),
          speaker:
            input.speaker === undefined ? current.speaker : normalizeNullableText(input.speaker),
          scripture:
            input.scripture === undefined
              ? current.scripture
              : normalizeNullableText(input.scripture),
          theme: input.theme === undefined ? current.theme : normalizeNullableText(input.theme),
          rosterMode,
          status: input.status ?? current.status,
        })
        .where(eq(meetingTable.id, id))
        .returning();

      if (!updated) {
        throw seriesHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
      }

      if (replaceRoster) {
        await transaction.delete(meetingRoster).where(eq(meetingRoster.meetingId, id));

        if (replacementRosterIds.length > 0) {
          await transaction.insert(meetingRoster).values(
            replacementRosterIds.map((personId) => ({
              meetingId: id,
              personId,
              source:
                rosterMode === RosterMode.InviteList ? ('invited' as const) : ('group' as const),
            })),
          );
        }
      }

      return toMeeting(updated);
    });
  }

  async removeMeeting(actor: MeetingActor, id: UUID): Promise<void> {
    const meeting = await this.loadMeeting(id);

    if (!(await this.canManageMeeting(actor, meeting))) {
      throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Meeting is outside the assigned groups');
    }

    const removed = await this.db
      .delete(meetingTable)
      .where(eq(meetingTable.id, id))
      .returning({ id: meetingTable.id });

    if (removed.length === 0) {
      throw seriesHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
    }
  }

  private meetingGroupCondition(groupIds: readonly UUID[]): SQL {
    if (groupIds.length === 0) {
      return sql`false`;
    }

    return sql`(
      exists (
        select 1 from ${meetingTargetGroups}
        where ${meetingTargetGroups.seriesId} = ${meetingTable.seriesId}
          and ${inArray(meetingTargetGroups.groupId, [...groupIds])}
      )
      or exists (
        select 1 from ${meetingRoster}
        inner join ${groupMemberships}
          on ${groupMemberships.personId} = ${meetingRoster.personId}
        where ${meetingRoster.meetingId} = ${meetingTable.id}
          and ${inArray(groupMemberships.groupId, [...groupIds])}
      )
    )`;
  }

  private meetingVisibilityCondition(actor: MeetingActor): SQL | null {
    if (isMeetingAdministrator(actor)) {
      return null;
    }

    const publicMeeting = sql`${meetingTable.rosterMode} in ('all', 'open')`;
    const groupIds = meetingActorGroupIds(actor);

    if (actor.roles.includes(Role.GroupLeader) && groupIds.length > 0) {
      return sql`(${publicMeeting} or ${this.meetingGroupCondition(groupIds)})`;
    }

    return publicMeeting;
  }

  private async loadMeeting(id: UUID): Promise<typeof meetingTable.$inferSelect> {
    const [meeting] = await this.db
      .select()
      .from(meetingTable)
      .where(eq(meetingTable.id, id))
      .limit(1);

    if (!meeting) {
      throw seriesHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
    }

    return meeting;
  }

  private async canReadMeeting(
    actor: MeetingActor,
    meeting: typeof meetingTable.$inferSelect,
  ): Promise<boolean> {
    if (isMeetingAdministrator(actor)) {
      return true;
    }

    if (meeting.rosterMode === RosterMode.All || meeting.rosterMode === RosterMode.Open) {
      return true;
    }

    return actor.roles.includes(Role.GroupLeader) && this.meetingTouchesActorGroups(actor, meeting);
  }

  private async canManageMeeting(
    actor: MeetingActor,
    meeting: typeof meetingTable.$inferSelect,
  ): Promise<boolean> {
    if (isMeetingAdministrator(actor)) {
      return true;
    }

    if (!actor.roles.includes(Role.GroupLeader)) {
      return false;
    }

    if (meeting.seriesId) {
      const targetGroups = await this.loadTargetGroups([meeting.seriesId]);
      return canManageTargetGroups(actor, targetGroups.get(meeting.seriesId) ?? []);
    }

    const rosterPersonIds = await this.loadRosterPersonIds(meeting.id);
    if (rosterPersonIds.length === 0) {
      return false;
    }

    const actorGroupIds = meetingActorGroupIds(actor);
    if (actorGroupIds.length === 0) {
      return false;
    }

    const today = this.now().toISOString().slice(0, 10);
    const coveredPeople = await this.db
      .selectDistinct({ personId: groupMemberships.personId })
      .from(groupMemberships)
      .where(
        and(
          inArray(groupMemberships.personId, rosterPersonIds),
          inArray(groupMemberships.groupId, actorGroupIds),
          lte(groupMemberships.validFrom, today),
          or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today)),
        ),
      );

    return coveredPeople.length === rosterPersonIds.length;
  }

  private async meetingTouchesActorGroups(
    actor: MeetingActor,
    meeting: typeof meetingTable.$inferSelect,
  ): Promise<boolean> {
    const actorGroupIds = meetingActorGroupIds(actor);
    if (actorGroupIds.length === 0) {
      return false;
    }

    if (meeting.seriesId) {
      const targetGroups = await this.loadTargetGroups([meeting.seriesId]);
      if (
        (targetGroups.get(meeting.seriesId) ?? []).some((groupId) =>
          actorGroupIds.includes(groupId),
        )
      ) {
        return true;
      }
    }

    const today = this.now().toISOString().slice(0, 10);
    const [matched] = await this.db
      .select({ personId: meetingRoster.personId })
      .from(meetingRoster)
      .innerJoin(groupMemberships, eq(groupMemberships.personId, meetingRoster.personId))
      .where(
        and(
          eq(meetingRoster.meetingId, meeting.id),
          inArray(groupMemberships.groupId, actorGroupIds),
          lte(groupMemberships.validFrom, today),
          or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today)),
        ),
      )
      .limit(1);

    return Boolean(matched);
  }

  private async loadRosterPersonIds(meetingId: UUID): Promise<UUID[]> {
    const rows = await this.db
      .select({ personId: meetingRoster.personId })
      .from(meetingRoster)
      .where(eq(meetingRoster.meetingId, meetingId));
    return rows.map((row) => row.personId);
  }

  private async memberIdsForGroups(groupIds: readonly UUID[], at: Date): Promise<UUID[]> {
    if (groupIds.length === 0) {
      return [];
    }

    const date = at.toISOString().slice(0, 10);
    const rows = await this.db
      .selectDistinct({ personId: groupMemberships.personId })
      .from(groupMemberships)
      .innerJoin(people, eq(people.id, groupMemberships.personId))
      .where(
        and(
          inArray(groupMemberships.groupId, [...groupIds]),
          lte(groupMemberships.validFrom, date),
          or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, date)),
          eq(people.status, 'active'),
          isNull(people.archivedAt),
        ),
      );

    return rows.map((row) => row.personId);
  }

  private async assertPeopleExist(personIds: readonly UUID[]): Promise<void> {
    if (personIds.length === 0) {
      return;
    }

    const rows = await this.db
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          inArray(people.id, [...personIds]),
          eq(people.status, 'active'),
          isNull(people.archivedAt),
        ),
      );

    if (rows.length !== personIds.length) {
      throw seriesHttpError(400, 'PERSON_NOT_FOUND', 'One or more invitees do not exist');
    }
  }

  private async assertPeopleInActorGroups(
    actor: MeetingActor,
    personIds: readonly UUID[],
  ): Promise<void> {
    const actorGroupIds = meetingActorGroupIds(actor);

    if (personIds.length === 0 || actorGroupIds.length === 0) {
      throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Invitees must belong to an assigned group');
    }

    const today = this.now().toISOString().slice(0, 10);
    const rows = await this.db
      .selectDistinct({ personId: groupMemberships.personId })
      .from(groupMemberships)
      .where(
        and(
          inArray(groupMemberships.personId, [...personIds]),
          inArray(groupMemberships.groupId, actorGroupIds),
          lte(groupMemberships.validFrom, today),
          or(isNull(groupMemberships.validTo), gte(groupMemberships.validTo, today)),
        ),
      );

    if (rows.length !== personIds.length) {
      throw seriesHttpError(403, 'MEETING_FORBIDDEN', 'Invitees must belong to an assigned group');
    }
  }

  private async loadSeries(id: UUID): Promise<MeetingSeriesRecord> {
    const [row] = await this.db
      .select()
      .from(meetingSeries)
      .where(eq(meetingSeries.id, id))
      .limit(1);

    if (!row) {
      throw seriesHttpError(404, 'MEETING_SERIES_NOT_FOUND', 'Meeting series not found');
    }

    const targetGroups = await this.loadTargetGroups([id]);
    return this.toSeries(row, targetGroups.get(id) ?? []);
  }

  private async loadTargetGroups(seriesIds: readonly UUID[]): Promise<Map<UUID, UUID[]>> {
    if (seriesIds.length === 0) {
      return new Map();
    }

    const rows = await this.db
      .select({ seriesId: meetingTargetGroups.seriesId, groupId: meetingTargetGroups.groupId })
      .from(meetingTargetGroups)
      .where(inArray(meetingTargetGroups.seriesId, [...seriesIds]))
      .orderBy(asc(meetingTargetGroups.groupId));
    const result = new Map<UUID, UUID[]>();

    for (const row of rows) {
      const groupIds = result.get(row.seriesId) ?? [];
      groupIds.push(row.groupId);
      result.set(row.seriesId, groupIds);
    }

    return result;
  }

  private toSeries(
    row: typeof meetingSeries.$inferSelect,
    targetGroupIds: UUID[],
  ): MeetingSeriesRecord {
    return {
      id: row.id,
      name: row.name,
      meetingType: row.meetingType as MeetingType,
      recurrence: toMeetingRecurrence(storedRecurrenceFromRow(row.recurrence)),
      location: row.location,
      targetGroupIds,
      active: row.active,
    };
  }

  private canReadSeries(actor: MeetingActor, series: MeetingSeriesRecord): boolean {
    if (isMeetingAdministrator(actor)) {
      return true;
    }

    if (!series.active) {
      return false;
    }

    if (series.targetGroupIds.length === 0) {
      return true;
    }

    if (!actor.roles.includes(Role.GroupLeader)) {
      return false;
    }

    const assignedGroupIds = new Set(meetingActorGroupIds(actor));
    return series.targetGroupIds.some((groupId) => assignedGroupIds.has(groupId));
  }

  private async assertGroupsExist(groupIds: readonly UUID[]): Promise<void> {
    if (groupIds.length === 0) {
      return;
    }

    const rows = await this.db
      .select({ id: groups.id })
      .from(groups)
      .where(inArray(groups.id, [...groupIds]));

    if (rows.length !== groupIds.length) {
      throw seriesHttpError(400, 'GROUP_NOT_FOUND', 'One or more target groups do not exist');
    }
  }
}

export class LazyDatabaseMeetingsService implements MeetingsService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseMeetingsService | null = null;

  listSeries(actor: MeetingActor): Promise<MeetingSeriesRecord[]> {
    return this.getService().listSeries(actor);
  }

  getSeries(actor: MeetingActor, id: UUID): Promise<MeetingSeriesRecord> {
    return this.getService().getSeries(actor, id);
  }

  createSeries(actor: MeetingActor, input: CreateMeetingSeriesInput): Promise<MeetingSeriesResult> {
    return this.getService().createSeries(actor, input);
  }

  updateSeries(
    actor: MeetingActor,
    id: UUID,
    input: UpdateMeetingSeriesInput,
  ): Promise<MeetingSeriesResult> {
    return this.getService().updateSeries(actor, id, input);
  }

  getMeeting(actor: MeetingActor, id: UUID): Promise<Meeting> {
    return this.getService().getMeeting(actor, id);
  }

  createMeeting(actor: MeetingActor, input: CreateMeetingInput): Promise<Meeting> {
    return this.getService().createMeeting(actor, input);
  }

  updateMeeting(actor: MeetingActor, id: UUID, input: UpdateMeetingInput): Promise<Meeting> {
    return this.getService().updateMeeting(actor, id, input);
  }

  removeMeeting(actor: MeetingActor, id: UUID): Promise<void> {
    return this.getService().removeMeeting(actor, id);
  }

  listMeetings(actor: MeetingActor, query: MeetingListQuery): Promise<MeetingListResult> {
    return this.getService().listMeetings(actor, query);
  }

  getRoster(actor: MeetingActor, id: UUID): Promise<MeetingRosterResponseDto> {
    return this.getService().getRoster(actor, id);
  }

  getAttendanceHistory(
    actor: MeetingActor,
    personId: UUID,
    months: number,
  ): Promise<AttendanceHistoryResult> {
    return this.getService().getAttendanceHistory(actor, personId, months);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseMeetingsService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseMeetingsService(this.connection.db);
    }

    return this.service;
  }
}
