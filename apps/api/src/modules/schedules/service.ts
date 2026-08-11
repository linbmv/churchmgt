import {
  SCHEDULE_STATUSES,
  SERVICE_TYPES,
  type CreateScheduleDto,
  type CreateSwapRequestDto,
  type ISODate,
  type ScheduleStatus,
  type ServiceType,
  type UUID,
  type UpdateNotificationPrefsDto,
  type UpdateScheduleDto,
} from '@pacams/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import {
  notificationPrefs,
  people,
  serviceSchedules,
  swapRequests,
  userAccounts,
} from '../../db/schema';
import { canRequestSwap, canResolveSwap, isScheduleAdministrator } from './access';
import type {
  CopyPreviousWeekResponse,
  MyScheduleResponse,
  NotificationPreferencesResponse,
  NotificationPreferencesService,
  ResolveSwapRequest,
  ScheduleActor,
  ScheduleConflictResponse,
  ScheduleListQuery,
  ScheduleListResponse,
  ScheduleRangeQuery,
  ScheduleVacancyResponse,
  SchedulesService,
  ServiceScheduleResponse,
  SwapRequestListQuery,
  SwapRequestResponse,
} from './types';

export function scheduleHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

export function assertIsoDate(value: string, field: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    throw scheduleHttpError(400, 'INVALID_SCHEDULE_DATE', `${field} must be an ISO date`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw scheduleHttpError(400, 'INVALID_SCHEDULE_DATE', `${field} must be an ISO date`);
  }
}

function assertRange(query: ScheduleRangeQuery): void {
  assertIsoDate(query.from, 'from');
  assertIsoDate(query.to, 'to');

  if (query.from > query.to) {
    throw scheduleHttpError(400, 'INVALID_SCHEDULE_DATE_RANGE', 'from must not be after to');
  }
}

export function addDays(date: ISODate, days: number): ISODate {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return shifted.toISOString().slice(0, 10);
}

export function computeScheduleConflicts(
  items: readonly ServiceScheduleResponse[],
): ScheduleConflictResponse[] {
  const byPersonSlot = new Map<string, ServiceScheduleResponse[]>();

  for (const item of items) {
    if (!item.personId) continue;
    const key = `${item.date}:${item.serviceType}:${item.personId}`;
    const bucket = byPersonSlot.get(key) ?? [];
    bucket.push(item);
    byPersonSlot.set(key, bucket);
  }

  return [...byPersonSlot.values()]
    .filter((bucket) => bucket.length > 1)
    .map((bucket) => {
      const first = bucket[0]!;
      return {
        scheduleIds: bucket.map((item) => item.id),
        date: first.date,
        serviceType: first.serviceType,
        personId: first.personId,
        personName: first.personName,
      };
    });
}

type ScheduleRow = typeof serviceSchedules.$inferSelect;
type ScheduleJoinedRow = {
  schedule: ScheduleRow;
  personName: string | null;
};

function toScheduleResponse(row: ScheduleJoinedRow): ServiceScheduleResponse {
  const schedule = row.schedule;
  const personName = schedule.personId ? row.personName : null;

  return {
    id: schedule.id,
    date: schedule.date,
    serviceType: schedule.serviceType as ServiceType,
    position: schedule.position,
    personId: schedule.personId,
    personName,
    person:
      schedule.personId && personName ? { id: schedule.personId, displayName: personName } : null,
    assignedBy: schedule.assignedBy,
    status: (schedule.status ?? 'pending') as ScheduleStatus,
    notes: schedule.notes,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
  };
}

function toVacancy(item: ServiceScheduleResponse): ScheduleVacancyResponse {
  return {
    id: item.id,
    date: item.date,
    serviceType: item.serviceType,
    position: item.position,
    reason: item.notes,
  };
}

export class DatabaseSchedulesService implements SchedulesService {
  constructor(private readonly db: Database) {}

  async list(actor: ScheduleActor, query: ScheduleListQuery): Promise<ScheduleListResponse> {
    const items = await this.loadRange(query, query.serviceType);
    const slotKeys = new Set<string>();
    const slots = items.flatMap((item) => {
      const key = `${item.date}:${item.serviceType}`;
      if (slotKeys.has(key)) return [];
      slotKeys.add(key);
      return [{ date: item.date, serviceType: item.serviceType }];
    });

    return {
      items,
      positions: [...new Set(items.map((item) => item.position))],
      slots,
      vacancies: items.filter((item) => item.personId === null).map(toVacancy),
      conflicts: computeScheduleConflicts(items),
    };
  }

  async listMine(actor: ScheduleActor, query: ScheduleRangeQuery): Promise<MyScheduleResponse> {
    assertRange(query);
    const rows = await this.selectSchedules(
      and(
        gte(serviceSchedules.date, query.from),
        lte(serviceSchedules.date, query.to),
        eq(serviceSchedules.personId, actor.personId),
      )!,
    );
    const items = rows.map(toScheduleResponse);

    return { items, conflicts: computeScheduleConflicts(items) };
  }

  async listVacancies(
    actor: ScheduleActor,
    query: ScheduleRangeQuery,
  ): Promise<ScheduleVacancyResponse[]> {
    assertRange(query);
    const rows = await this.selectSchedules(
      and(
        gte(serviceSchedules.date, query.from),
        lte(serviceSchedules.date, query.to),
        isNull(serviceSchedules.personId),
      )!,
    );

    return rows.map(toScheduleResponse).map(toVacancy);
  }

  async create(actor: ScheduleActor, input: CreateScheduleDto): Promise<ServiceScheduleResponse> {
    if (!isScheduleAdministrator(actor)) {
      throw this.manageForbidden();
    }

    assertIsoDate(input.date, 'date');
    this.assertServiceType(input.serviceType);
    const position = input.position.trim();

    if (!position) {
      throw scheduleHttpError(400, 'SCHEDULE_POSITION_REQUIRED', 'position must not be empty');
    }

    if (input.personId) {
      await this.assertPersonExists(input.personId);
    }

    const [existing] = await this.db
      .select({ id: serviceSchedules.id })
      .from(serviceSchedules)
      .where(
        and(
          eq(serviceSchedules.date, input.date),
          eq(serviceSchedules.serviceType, input.serviceType),
          eq(serviceSchedules.position, position),
        ),
      )
      .limit(1);

    if (existing) {
      throw scheduleHttpError(
        409,
        'SCHEDULE_SLOT_TAKEN',
        'A schedule already exists for this date, service and position',
      );
    }

    const [created] = await this.db
      .insert(serviceSchedules)
      .values({
        date: input.date,
        serviceType: input.serviceType,
        position,
        personId: input.personId ?? null,
        assignedBy: actor.userId,
        notes: input.notes?.trim() || null,
      })
      .returning();

    if (!created) {
      throw scheduleHttpError(500, 'SCHEDULE_CREATE_FAILED', 'Schedule could not be created');
    }

    return this.hydrateOne(created.id);
  }

  async update(
    actor: ScheduleActor,
    id: UUID,
    input: UpdateScheduleDto,
  ): Promise<ServiceScheduleResponse> {
    if (!isScheduleAdministrator(actor)) {
      throw this.manageForbidden();
    }

    const changes: Partial<typeof serviceSchedules.$inferInsert> = {};

    if (input.personId !== undefined) {
      if (input.personId) {
        await this.assertPersonExists(input.personId);
      }

      changes.personId = input.personId;
    }

    if (input.status !== undefined) {
      if (!SCHEDULE_STATUSES.includes(input.status)) {
        throw scheduleHttpError(400, 'INVALID_SCHEDULE_STATUS', 'status is not valid');
      }

      changes.status = input.status;
    }

    if (input.notes !== undefined) {
      changes.notes = input.notes.trim() || null;
    }

    if (Object.keys(changes).length === 0) {
      throw scheduleHttpError(400, 'SCHEDULE_UPDATE_EMPTY', 'No schedule changes were provided');
    }

    changes.updatedAt = new Date();
    const [updated] = await this.db
      .update(serviceSchedules)
      .set(changes)
      .where(eq(serviceSchedules.id, id))
      .returning({ id: serviceSchedules.id });

    if (!updated) {
      throw this.notFound();
    }

    return this.hydrateOne(updated.id);
  }

  async remove(actor: ScheduleActor, id: UUID): Promise<void> {
    if (!isScheduleAdministrator(actor)) {
      throw this.manageForbidden();
    }

    const deleted = await this.db
      .delete(serviceSchedules)
      .where(eq(serviceSchedules.id, id))
      .returning({ id: serviceSchedules.id });

    if (deleted.length === 0) {
      throw this.notFound();
    }
  }

  async copyPreviousWeek(
    actor: ScheduleActor,
    weekStart: ISODate,
  ): Promise<CopyPreviousWeekResponse> {
    if (!isScheduleAdministrator(actor)) {
      throw this.manageForbidden();
    }

    assertIsoDate(weekStart, 'weekStart');
    const previousStart = addDays(weekStart, -7);
    const previousEnd = addDays(weekStart, -1);
    const targetEnd = addDays(weekStart, 6);

    return this.db.transaction(async (transaction) => {
      const [sourceRows, targetRows] = await Promise.all([
        transaction
          .select()
          .from(serviceSchedules)
          .where(
            and(gte(serviceSchedules.date, previousStart), lte(serviceSchedules.date, previousEnd)),
          )
          .orderBy(asc(serviceSchedules.date), asc(serviceSchedules.position)),
        transaction
          .select({
            date: serviceSchedules.date,
            serviceType: serviceSchedules.serviceType,
            position: serviceSchedules.position,
          })
          .from(serviceSchedules)
          .where(and(gte(serviceSchedules.date, weekStart), lte(serviceSchedules.date, targetEnd))),
      ]);
      const taken = new Set(
        targetRows.map((row) => `${row.date}:${row.serviceType}:${row.position}`),
      );
      const inserts = sourceRows.flatMap((row) => {
        const date = addDays(row.date, 7);
        const key = `${date}:${row.serviceType}:${row.position}`;

        if (taken.has(key)) return [];
        taken.add(key);

        return [
          {
            date,
            serviceType: row.serviceType,
            position: row.position,
            personId: row.personId,
            assignedBy: actor.userId,
            notes: row.notes,
          },
        ];
      });

      if (inserts.length > 0) {
        await transaction.insert(serviceSchedules).values(inserts);
      }

      return {
        copied: sourceRows.length,
        created: inserts.length,
        skipped: sourceRows.length - inserts.length,
        conflicts: [],
      };
    });
  }

  async listSwapRequests(
    actor: ScheduleActor,
    query: SwapRequestListQuery,
  ): Promise<SwapRequestResponse[]> {
    const conditions = [];

    if (query.status) {
      conditions.push(eq(swapRequests.status, query.status));
    }

    if (!isScheduleAdministrator(actor)) {
      conditions.push(
        or(eq(swapRequests.requesterId, actor.userId), eq(swapRequests.targetId, actor.userId))!,
      );
    }

    const rows = await this.db
      .select({ swap: swapRequests })
      .from(swapRequests)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(swapRequests.createdAt), desc(swapRequests.id));

    return this.hydrateSwaps(
      actor,
      rows.map((row) => row.swap),
    );
  }

  async createSwapRequest(
    actor: ScheduleActor,
    input: CreateSwapRequestDto,
  ): Promise<SwapRequestResponse> {
    const [schedule] = await this.db
      .select()
      .from(serviceSchedules)
      .where(eq(serviceSchedules.id, input.scheduleId))
      .limit(1);

    if (!schedule) {
      throw this.notFound();
    }

    if (!canRequestSwap(actor, schedule.personId)) {
      throw scheduleHttpError(
        403,
        'SWAP_REQUEST_FORBIDDEN',
        'Only the assigned member or an administrator can request a swap',
      );
    }

    if (input.targetId) {
      const [target] = await this.db
        .select({ id: userAccounts.id })
        .from(userAccounts)
        .where(eq(userAccounts.id, input.targetId))
        .limit(1);

      if (!target) {
        throw scheduleHttpError(404, 'SWAP_TARGET_NOT_FOUND', 'Swap target was not found');
      }
    }

    const [pending] = await this.db
      .select({ id: swapRequests.id })
      .from(swapRequests)
      .where(and(eq(swapRequests.scheduleId, input.scheduleId), eq(swapRequests.status, 'pending')))
      .limit(1);

    if (pending) {
      throw scheduleHttpError(
        409,
        'SWAP_REQUEST_PENDING',
        'A pending swap request already exists for this schedule',
      );
    }

    const [created] = await this.db
      .insert(swapRequests)
      .values({
        scheduleId: input.scheduleId,
        requesterId: actor.userId,
        targetId: input.targetId ?? null,
        reason: input.reason?.trim() || null,
      })
      .returning();

    if (!created) {
      throw scheduleHttpError(500, 'SWAP_CREATE_FAILED', 'Swap request could not be created');
    }

    const [hydrated] = await this.hydrateSwaps(actor, [created]);
    return hydrated!;
  }

  async resolveSwapRequest(
    actor: ScheduleActor,
    id: UUID,
    input: ResolveSwapRequest,
  ): Promise<SwapRequestResponse> {
    const resolved = await this.db.transaction(async (transaction) => {
      const [swap] = await transaction
        .select()
        .from(swapRequests)
        .where(eq(swapRequests.id, id))
        .limit(1)
        .for('update');

      if (!swap) {
        throw scheduleHttpError(404, 'SWAP_REQUEST_NOT_FOUND', 'Swap request not found');
      }

      if (!canResolveSwap(actor, swap.targetId)) {
        throw scheduleHttpError(
          403,
          'SWAP_RESOLVE_FORBIDDEN',
          'Only the swap target or an administrator can resolve this request',
        );
      }

      if (swap.status !== 'pending') {
        throw scheduleHttpError(
          409,
          'SWAP_ALREADY_RESOLVED',
          'This swap request has already been resolved',
        );
      }

      if (input.status === 'approved') {
        let nextPersonId: UUID | null = null;

        if (swap.targetId) {
          const [target] = await transaction
            .select({ personId: userAccounts.personId })
            .from(userAccounts)
            .where(eq(userAccounts.id, swap.targetId))
            .limit(1);
          nextPersonId = target?.personId ?? null;
        }

        await transaction
          .update(serviceSchedules)
          .set({ personId: nextPersonId, status: 'swapped', updatedAt: new Date() })
          .where(eq(serviceSchedules.id, swap.scheduleId));
      }

      const [updated] = await transaction
        .update(swapRequests)
        .set({ status: input.status, resolvedAt: new Date() })
        .where(eq(swapRequests.id, id))
        .returning();

      if (!updated) {
        throw scheduleHttpError(500, 'SWAP_RESOLVE_FAILED', 'Swap request could not be resolved');
      }

      return updated;
    });
    const [hydrated] = await this.hydrateSwaps(actor, [resolved]);
    return hydrated!;
  }

  private async loadRange(
    query: ScheduleListQuery,
    serviceType?: ServiceType,
  ): Promise<ServiceScheduleResponse[]> {
    assertRange(query);

    if (serviceType) {
      this.assertServiceType(serviceType);
    }

    const conditions = [
      gte(serviceSchedules.date, query.from),
      lte(serviceSchedules.date, query.to),
    ];

    if (serviceType) {
      conditions.push(eq(serviceSchedules.serviceType, serviceType));
    }

    const rows = await this.selectSchedules(and(...conditions)!);
    return rows.map(toScheduleResponse);
  }

  private selectSchedules(
    condition: ReturnType<typeof sql> | ReturnType<typeof and>,
  ): Promise<ScheduleJoinedRow[]> {
    return this.db
      .select({ schedule: serviceSchedules, personName: people.displayName })
      .from(serviceSchedules)
      .leftJoin(people, eq(serviceSchedules.personId, people.id))
      .where(condition)
      .orderBy(
        asc(serviceSchedules.date),
        asc(serviceSchedules.serviceType),
        asc(serviceSchedules.position),
      );
  }

  private async hydrateOne(id: UUID): Promise<ServiceScheduleResponse> {
    const [row] = await this.selectSchedules(eq(serviceSchedules.id, id));

    if (!row) {
      throw this.notFound();
    }

    return toScheduleResponse(row);
  }

  private async hydrateSwaps(
    actor: ScheduleActor,
    rows: readonly (typeof swapRequests.$inferSelect)[],
  ): Promise<SwapRequestResponse[]> {
    if (rows.length === 0) {
      return [];
    }

    const scheduleIds = [...new Set(rows.map((row) => row.scheduleId))];
    const userIds = [
      ...new Set(rows.flatMap((row) => [row.requesterId, ...(row.targetId ? [row.targetId] : [])])),
    ];
    const [scheduleRows, userRows] = await Promise.all([
      this.selectSchedules(inArray(serviceSchedules.id, scheduleIds)),
      this.db
        .select({ userId: userAccounts.id, displayName: people.displayName })
        .from(userAccounts)
        .leftJoin(people, eq(userAccounts.personId, people.id))
        .where(inArray(userAccounts.id, userIds)),
    ]);
    const schedulesById = new Map(
      scheduleRows.map((row) => [row.schedule.id, toScheduleResponse(row)]),
    );
    const namesByUserId = new Map(userRows.map((row) => [row.userId, row.displayName]));

    return rows.map((row) => ({
      id: row.id,
      scheduleId: row.scheduleId,
      requesterId: row.requesterId,
      requesterName: namesByUserId.get(row.requesterId) ?? null,
      targetId: row.targetId,
      targetName: row.targetId ? (namesByUserId.get(row.targetId) ?? null) : null,
      reason: row.reason,
      status: (row.status ?? 'pending') as SwapRequestResponse['status'],
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      canResolve: (row.status ?? 'pending') === 'pending' && canResolveSwap(actor, row.targetId),
      schedule: schedulesById.get(row.scheduleId) ?? null,
    }));
  }

  private assertServiceType(value: string): asserts value is ServiceType {
    if (!SERVICE_TYPES.includes(value as ServiceType)) {
      throw scheduleHttpError(400, 'INVALID_SERVICE_TYPE', 'serviceType is not valid');
    }
  }

  private async assertPersonExists(personId: UUID): Promise<void> {
    const [person] = await this.db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.id, personId), eq(people.status, 'active'), isNull(people.archivedAt)))
      .limit(1);

    if (!person) {
      throw scheduleHttpError(404, 'SCHEDULE_PERSON_NOT_FOUND', 'Person was not found');
    }
  }

  private manageForbidden(): Error {
    return scheduleHttpError(
      403,
      'SCHEDULE_MANAGE_FORBIDDEN',
      'Only an administrator can manage schedules',
    );
  }

  private notFound(): Error {
    return scheduleHttpError(404, 'SCHEDULE_NOT_FOUND', 'Schedule not found');
  }
}

export class DatabaseNotificationPreferencesService implements NotificationPreferencesService {
  constructor(private readonly db: Database) {}

  async get(actor: ScheduleActor): Promise<NotificationPreferencesResponse> {
    const [row] = await this.db
      .select()
      .from(notificationPrefs)
      .where(eq(notificationPrefs.userId, actor.userId))
      .limit(1);

    return this.toResponse(row);
  }

  async update(
    actor: ScheduleActor,
    input: UpdateNotificationPrefsDto,
  ): Promise<NotificationPreferencesResponse> {
    if (input.scheduleReminderDays !== undefined) {
      if (
        !Number.isInteger(input.scheduleReminderDays) ||
        input.scheduleReminderDays < 0 ||
        input.scheduleReminderDays > 30
      ) {
        throw scheduleHttpError(
          400,
          'INVALID_REMINDER_DAYS',
          'scheduleReminderDays must be an integer between 0 and 30',
        );
      }
    }

    const now = new Date();
    const [row] = await this.db
      .insert(notificationPrefs)
      .values({
        userId: actor.userId,
        emailEnabled: input.emailEnabled ?? true,
        scheduleReminderDays: input.scheduleReminderDays ?? 2,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: notificationPrefs.userId,
        set: {
          ...(input.emailEnabled !== undefined ? { emailEnabled: input.emailEnabled } : {}),
          ...(input.scheduleReminderDays !== undefined
            ? { scheduleReminderDays: input.scheduleReminderDays }
            : {}),
          updatedAt: now,
        },
      })
      .returning();

    return this.toResponse(row);
  }

  private toResponse(
    row: typeof notificationPrefs.$inferSelect | undefined,
  ): NotificationPreferencesResponse {
    return {
      emailEnabled: row?.emailEnabled ?? true,
      scheduleReminderDays: row?.scheduleReminderDays ?? 2,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
    };
  }
}

export class LazyDatabaseSchedulesService implements SchedulesService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseSchedulesService | null = null;

  list(actor: ScheduleActor, query: ScheduleListQuery): Promise<ScheduleListResponse> {
    return this.getService().list(actor, query);
  }

  listMine(actor: ScheduleActor, query: ScheduleRangeQuery): Promise<MyScheduleResponse> {
    return this.getService().listMine(actor, query);
  }

  listVacancies(
    actor: ScheduleActor,
    query: ScheduleRangeQuery,
  ): Promise<ScheduleVacancyResponse[]> {
    return this.getService().listVacancies(actor, query);
  }

  create(actor: ScheduleActor, input: CreateScheduleDto): Promise<ServiceScheduleResponse> {
    return this.getService().create(actor, input);
  }

  update(
    actor: ScheduleActor,
    id: UUID,
    input: UpdateScheduleDto,
  ): Promise<ServiceScheduleResponse> {
    return this.getService().update(actor, id, input);
  }

  remove(actor: ScheduleActor, id: UUID): Promise<void> {
    return this.getService().remove(actor, id);
  }

  copyPreviousWeek(actor: ScheduleActor, weekStart: ISODate): Promise<CopyPreviousWeekResponse> {
    return this.getService().copyPreviousWeek(actor, weekStart);
  }

  listSwapRequests(
    actor: ScheduleActor,
    query: SwapRequestListQuery,
  ): Promise<SwapRequestResponse[]> {
    return this.getService().listSwapRequests(actor, query);
  }

  createSwapRequest(
    actor: ScheduleActor,
    input: CreateSwapRequestDto,
  ): Promise<SwapRequestResponse> {
    return this.getService().createSwapRequest(actor, input);
  }

  resolveSwapRequest(
    actor: ScheduleActor,
    id: UUID,
    input: ResolveSwapRequest,
  ): Promise<SwapRequestResponse> {
    return this.getService().resolveSwapRequest(actor, id, input);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseSchedulesService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseSchedulesService(this.connection.db);
    }

    return this.service;
  }
}

export class LazyDatabaseNotificationPreferencesService implements NotificationPreferencesService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseNotificationPreferencesService | null = null;

  get(actor: ScheduleActor): Promise<NotificationPreferencesResponse> {
    return this.getService().get(actor);
  }

  update(
    actor: ScheduleActor,
    input: UpdateNotificationPrefsDto,
  ): Promise<NotificationPreferencesResponse> {
    return this.getService().update(actor, input);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseNotificationPreferencesService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseNotificationPreferencesService(this.connection.db);
    }

    return this.service;
  }
}
