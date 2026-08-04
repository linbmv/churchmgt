import type {
  CreateVisitRequestDto,
  UUID,
  VisitDto,
  VisitFollowUpListItemDto,
  VisitSubjectDto,
  VisitWorkerDto,
} from '@pacams/shared';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
} from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { people, userAccounts, visits, visitSubjects, visitWorkers } from '../../db/schema';
import { canManageVisit, isVisitAdministrator } from './access';
import type { UpdateVisitRequest, VisitActor, VisitListQuery, VisitsService } from './types';

export const DELETED_VISIT_TAG = '__pacams:deleted__';

export function visitHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function assertIsoDate(value: string, field: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    throw visitHttpError(400, 'INVALID_VISIT_DATE', `${field} must be an ISO date`);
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
    throw visitHttpError(400, 'INVALID_VISIT_DATE', `${field} must be an ISO date`);
  }
}

function uniqueIds(ids: readonly UUID[], field: string): UUID[] {
  if (ids.length === 0) {
    throw visitHttpError(400, 'VISIT_RELATION_REQUIRED', `${field} must not be empty`);
  }

  const unique = [...new Set(ids)];

  if (unique.length !== ids.length) {
    throw visitHttpError(400, 'DUPLICATE_VISIT_RELATION', `${field} must contain unique ids`);
  }

  return unique;
}

function normalizeTags(tags: readonly string[]): string[] {
  const normalized = tags.map((tag) => tag.trim()).filter(Boolean);

  if (normalized.includes(DELETED_VISIT_TAG)) {
    throw visitHttpError(400, 'RESERVED_VISIT_TAG', 'A reserved visit tag was provided');
  }

  return [...new Set(normalized)];
}

export function markVisitDeleted(tags: readonly string[]): string[] {
  return tags.includes(DELETED_VISIT_TAG) ? [...tags] : [...tags, DELETED_VISIT_TAG];
}

function activeVisitCondition(): SQL {
  return sql<boolean>`not (${DELETED_VISIT_TAG} = any(${visits.tags}))`;
}

export function buildVisitListCondition(actor: VisitActor, query: VisitListQuery): SQL {
  const conditions: SQL[] = [activeVisitCondition()];

  if (!isVisitAdministrator(actor)) {
    conditions.push(sql<boolean>`exists (
      select 1 from ${visitWorkers}
      where ${visitWorkers.visitId} = ${visits.id}
        and ${visitWorkers.userId} = ${actor.userId}
    )`);
  }

  if (query.person) {
    conditions.push(sql<boolean>`exists (
      select 1 from ${visitSubjects}
      where ${visitSubjects.visitId} = ${visits.id}
        and ${visitSubjects.personId} = ${query.person}
    )`);
  }

  if (query.from) {
    conditions.push(gte(visits.occurredAt, query.from));
  }

  if (query.to) {
    conditions.push(lte(visits.occurredAt, query.to));
  }

  return and(...conditions) ?? sql<boolean>`true`;
}

export function buildVisitFollowUpCondition(actor: VisitActor): SQL {
  return and(buildVisitListCondition(actor, {}), isNotNull(visits.followUpNote))!;
}

export function buildVisitFollowUpOrder(): SQL[] {
  return [sql`${visits.followUpAt} asc nulls last`, desc(visits.occurredAt), desc(visits.id)];
}

export function isVisitFollowUpOverdue(followUpAt: string | null, today: string): boolean {
  return followUpAt !== null && followUpAt < today;
}

export class DatabaseVisitsService implements VisitsService {
  constructor(
    private readonly db: Database,
    private readonly today: () => string = () => new Date().toISOString().slice(0, 10),
  ) {}

  async list(actor: VisitActor, query: VisitListQuery): Promise<VisitDto[]> {
    if (query.from) assertIsoDate(query.from, 'from');
    if (query.to) assertIsoDate(query.to, 'to');

    if (query.from && query.to && query.from > query.to) {
      throw visitHttpError(400, 'INVALID_VISIT_DATE_RANGE', 'from must not be after to');
    }

    const rows = await this.db
      .select()
      .from(visits)
      .where(buildVisitListCondition(actor, query))
      .orderBy(desc(visits.occurredAt), desc(visits.id));

    return this.hydrate(rows);
  }

  async followUps(actor: VisitActor): Promise<VisitFollowUpListItemDto[]> {
    const rows = await this.db
      .select()
      .from(visits)
      .where(buildVisitFollowUpCondition(actor))
      .orderBy(...buildVisitFollowUpOrder());
    const hydrated = await this.hydrate(rows);
    const today = this.today();

    return hydrated.flatMap((visit) =>
      visit.followUpNote === null
        ? []
        : [
            {
              visitId: visit.id,
              occurredAt: visit.occurredAt,
              summary: visit.summary,
              tags: visit.tags,
              followUpNote: visit.followUpNote,
              followUpAt: visit.followUpAt,
              isOverdue: isVisitFollowUpOverdue(visit.followUpAt, today),
              subjects: visit.subjects,
              workers: visit.workers,
            },
          ],
    );
  }

  async create(actor: VisitActor, input: CreateVisitRequestDto): Promise<VisitDto> {
    assertIsoDate(input.occurredAt, 'occurredAt');
    const summary = input.summary.trim();

    if (!summary) {
      throw visitHttpError(400, 'VISIT_SUMMARY_REQUIRED', 'summary must not be empty');
    }

    const subjectIds = uniqueIds(input.subjectIds, 'subjectIds');
    const workerIds = uniqueIds(input.workerIds, 'workerIds');
    const tags = normalizeTags(input.tags);
    const followUp = input.followUp ?? null;
    const followUpNote = followUp?.note.trim() || null;
    const followUpAt = followUp?.at ?? null;

    if (followUp && !followUpNote) {
      throw visitHttpError(400, 'FOLLOW_UP_NOTE_REQUIRED', 'followUp.note must not be empty');
    }

    if (followUpAt) {
      assertIsoDate(followUpAt, 'followUp.at');
    }

    const [subjectRows, workerRows] = await Promise.all([
      this.db
        .select({ personId: people.id, displayName: people.displayName })
        .from(people)
        .where(
          and(
            inArray(people.id, subjectIds),
            eq(people.status, 'active'),
            isNull(people.archivedAt),
          ),
        ),
      this.db
        .select({ userId: userAccounts.id, displayName: people.displayName })
        .from(userAccounts)
        .innerJoin(people, eq(userAccounts.personId, people.id))
        .where(inArray(userAccounts.id, workerIds)),
    ]);

    if (subjectRows.length !== subjectIds.length) {
      throw visitHttpError(404, 'VISIT_SUBJECT_NOT_FOUND', 'A visit subject was not found');
    }

    if (workerRows.length !== workerIds.length) {
      throw visitHttpError(404, 'VISIT_WORKER_NOT_FOUND', 'A visit worker was not found');
    }

    const [created] = await this.db.transaction(async (transaction) => {
      const inserted = await transaction
        .insert(visits)
        .values({
          occurredAt: input.occurredAt,
          summary,
          tags,
          followUpNote,
          followUpAt,
          createdBy: actor.userId,
        })
        .returning();
      const visit = inserted[0];

      if (!visit) {
        throw visitHttpError(500, 'VISIT_CREATE_FAILED', 'Visit could not be created');
      }

      await transaction
        .insert(visitSubjects)
        .values(subjectIds.map((personId) => ({ visitId: visit.id, personId })));
      await transaction
        .insert(visitWorkers)
        .values(workerIds.map((userId) => ({ visitId: visit.id, userId })));

      return [visit];
    });

    if (!created) {
      throw visitHttpError(500, 'VISIT_CREATE_FAILED', 'Visit could not be created');
    }

    const subjectsById = new Map(subjectRows.map((subject) => [subject.personId, subject]));
    const workersById = new Map(workerRows.map((worker) => [worker.userId, worker]));
    const subjects = subjectIds.map((personId): VisitSubjectDto => subjectsById.get(personId)!);
    const workers = workerIds.map((userId): VisitWorkerDto => workersById.get(userId)!);

    return {
      ...created,
      subjects,
      workers,
    };
  }

  async update(actor: VisitActor, id: UUID, input: UpdateVisitRequest): Promise<VisitDto> {
    const changes: Partial<typeof visits.$inferInsert> = {};

    if (input.occurredAt !== undefined) {
      assertIsoDate(input.occurredAt, 'occurredAt');
      changes.occurredAt = input.occurredAt;
    }

    if (input.summary !== undefined) {
      const summary = input.summary.trim();

      if (!summary) {
        throw visitHttpError(400, 'VISIT_SUMMARY_REQUIRED', 'summary must not be empty');
      }

      changes.summary = summary;
    }

    if (input.tags !== undefined) {
      changes.tags = normalizeTags(input.tags);
    }

    if (input.followUp !== undefined) {
      const note = input.followUp?.note.trim() || null;
      const at = input.followUp?.at ?? null;

      if (input.followUp && !note) {
        throw visitHttpError(400, 'FOLLOW_UP_NOTE_REQUIRED', 'followUp.note must not be empty');
      }

      if (at) {
        assertIsoDate(at, 'followUp.at');
      }

      changes.followUpNote = note;
      changes.followUpAt = at;
    }

    const subjectIds =
      input.subjectIds === undefined ? undefined : uniqueIds(input.subjectIds, 'subjectIds');
    const workerIds =
      input.workerIds === undefined ? undefined : uniqueIds(input.workerIds, 'workerIds');

    const updated = await this.db.transaction(async (transaction) => {
      const [current] = await transaction
        .select()
        .from(visits)
        .where(and(eq(visits.id, id), activeVisitCondition()))
        .limit(1)
        .for('update');

      if (!current) {
        throw visitHttpError(404, 'VISIT_NOT_FOUND', 'Visit not found');
      }

      if (!canManageVisit(actor, current.createdBy)) {
        throw visitHttpError(
          403,
          'VISIT_MANAGE_FORBIDDEN',
          'Only the creator or an administrator can modify this visit',
        );
      }

      if (subjectIds) {
        const subjectRows = await transaction
          .select({ id: people.id })
          .from(people)
          .where(
            and(
              inArray(people.id, subjectIds),
              eq(people.status, 'active'),
              isNull(people.archivedAt),
            ),
          );

        if (subjectRows.length !== subjectIds.length) {
          throw visitHttpError(404, 'VISIT_SUBJECT_NOT_FOUND', 'A visit subject was not found');
        }
      }

      if (workerIds) {
        const workerRows = await transaction
          .select({ id: userAccounts.id })
          .from(userAccounts)
          .where(inArray(userAccounts.id, workerIds));

        if (workerRows.length !== workerIds.length) {
          throw visitHttpError(404, 'VISIT_WORKER_NOT_FOUND', 'A visit worker was not found');
        }
      }

      let visit = current;

      if (Object.keys(changes).length > 0) {
        const [changed] = await transaction
          .update(visits)
          .set(changes)
          .where(and(eq(visits.id, id), activeVisitCondition()))
          .returning();

        if (!changed) {
          throw visitHttpError(404, 'VISIT_NOT_FOUND', 'Visit not found');
        }

        visit = changed;
      }

      if (subjectIds) {
        await transaction.delete(visitSubjects).where(eq(visitSubjects.visitId, id));
        await transaction
          .insert(visitSubjects)
          .values(subjectIds.map((personId) => ({ visitId: id, personId })));
      }

      if (workerIds) {
        await transaction.delete(visitWorkers).where(eq(visitWorkers.visitId, id));
        await transaction
          .insert(visitWorkers)
          .values(workerIds.map((userId) => ({ visitId: id, userId })));
      }

      return visit;
    });
    const [result] = await this.hydrate([updated]);

    if (!result) {
      throw visitHttpError(500, 'VISIT_UPDATE_FAILED', 'Visit could not be loaded');
    }

    return result;
  }

  async remove(actor: VisitActor, id: UUID): Promise<void> {
    const [current] = await this.db
      .select({ createdBy: visits.createdBy, tags: visits.tags })
      .from(visits)
      .where(and(eq(visits.id, id), activeVisitCondition()))
      .limit(1);

    if (!current) {
      throw visitHttpError(404, 'VISIT_NOT_FOUND', 'Visit not found');
    }

    if (!canManageVisit(actor, current.createdBy)) {
      throw visitHttpError(
        403,
        'VISIT_MANAGE_FORBIDDEN',
        'Only the creator or an administrator can delete this visit',
      );
    }

    const deleted = await this.db
      .update(visits)
      .set({ tags: markVisitDeleted(current.tags) })
      .where(and(eq(visits.id, id), activeVisitCondition()))
      .returning({ id: visits.id });

    if (deleted.length === 0) {
      throw visitHttpError(404, 'VISIT_NOT_FOUND', 'Visit not found');
    }
  }

  private async hydrate(rows: readonly (typeof visits.$inferSelect)[]): Promise<VisitDto[]> {
    if (rows.length === 0) {
      return [];
    }

    const visitIds = rows.map((visit) => visit.id);
    const [subjectRows, workerRows] = await Promise.all([
      this.db
        .select({
          visitId: visitSubjects.visitId,
          personId: visitSubjects.personId,
          displayName: people.displayName,
        })
        .from(visitSubjects)
        .innerJoin(people, eq(visitSubjects.personId, people.id))
        .where(inArray(visitSubjects.visitId, visitIds))
        .orderBy(asc(people.displayName), asc(visitSubjects.personId)),
      this.db
        .select({
          visitId: visitWorkers.visitId,
          userId: visitWorkers.userId,
          displayName: people.displayName,
        })
        .from(visitWorkers)
        .innerJoin(userAccounts, eq(visitWorkers.userId, userAccounts.id))
        .innerJoin(people, eq(userAccounts.personId, people.id))
        .where(inArray(visitWorkers.visitId, visitIds))
        .orderBy(asc(people.displayName), asc(visitWorkers.userId)),
    ]);
    const subjectsByVisit = new Map<UUID, VisitSubjectDto[]>();
    const workersByVisit = new Map<UUID, VisitWorkerDto[]>();

    for (const { visitId, personId, displayName } of subjectRows) {
      const subjects = subjectsByVisit.get(visitId) ?? [];
      subjects.push({ personId, displayName });
      subjectsByVisit.set(visitId, subjects);
    }

    for (const { visitId, userId, displayName } of workerRows) {
      const workers = workersByVisit.get(visitId) ?? [];
      workers.push({ userId, displayName });
      workersByVisit.set(visitId, workers);
    }

    return rows.map((visit) => ({
      ...visit,
      tags: visit.tags.filter((tag) => tag !== DELETED_VISIT_TAG),
      subjects: subjectsByVisit.get(visit.id) ?? [],
      workers: workersByVisit.get(visit.id) ?? [],
    }));
  }
}

export class LazyDatabaseVisitsService implements VisitsService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseVisitsService | null = null;

  list(actor: VisitActor, query: VisitListQuery): Promise<VisitDto[]> {
    return this.getService().list(actor, query);
  }

  followUps(actor: VisitActor): Promise<VisitFollowUpListItemDto[]> {
    return this.getService().followUps(actor);
  }

  create(actor: VisitActor, input: CreateVisitRequestDto): Promise<VisitDto> {
    return this.getService().create(actor, input);
  }

  update(actor: VisitActor, id: UUID, input: UpdateVisitRequest): Promise<VisitDto> {
    return this.getService().update(actor, id, input);
  }

  remove(actor: VisitActor, id: UUID): Promise<void> {
    return this.getService().remove(actor, id);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseVisitsService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseVisitsService(this.connection.db);
    }

    return this.service;
  }
}
