import { FOLLOWUP_STAGES, type FollowupStage, type UUID } from '@pacams/shared';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { auditEvents, groupMemberships, groups, people, userAccounts } from '../../db/schema';
import type {
  FollowupActor,
  FollowupBoardDto,
  FollowupBoardQuery,
  FollowupPersonDto,
  FollowupService,
  FollowupWorkerDto,
  OverdueFollowupDto,
  OverdueFollowupListDto,
} from './types';

export const FOLLOWUP_STAGE_AUDIT_ACTION = 'people.followup_stage.update';
export const FOLLOWUP_STAGE_AUDIT_FIELD = 'followup_stage';

/** Days a person may dwell in a stage before showing up in the overdue list. */
export const FOLLOWUP_STAGE_THRESHOLD_DAYS: Record<FollowupStage, number | null> = {
  new_contact: 7,
  contacted: 14,
  attending: 30,
  baptized: null,
  member: null,
  inactive: null,
};

export function followupHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

export function isFollowupStage(value: unknown): value is FollowupStage {
  return typeof value === 'string' && FOLLOWUP_STAGES.some((stage) => stage === value);
}

export function computeDwellDays(stageChangedAt: string | null, now: Date): number {
  if (!stageChangedAt) {
    return 0;
  }

  const timestamp = new Date(stageChangedAt).getTime();

  if (Number.isNaN(timestamp)) {
    return 0;
  }

  return Math.max(0, Math.floor((now.getTime() - timestamp) / 86_400_000));
}

export function followupThresholdDays(stage: FollowupStage): number | null {
  return FOLLOWUP_STAGE_THRESHOLD_DAYS[stage];
}

export function toOverdueFollowup(person: FollowupPersonDto): OverdueFollowupDto | null {
  const thresholdDays = followupThresholdDays(person.stage);

  if (thresholdDays === null || person.dwellDays <= thresholdDays) {
    return null;
  }

  return {
    ...person,
    thresholdDays,
    overdueDays: person.dwellDays - thresholdDays,
  };
}

interface FollowupPersonRow {
  personId: UUID;
  displayName: string;
  stage: string | null;
  stageChangedAt: Date | null;
}

export class DatabaseFollowupService implements FollowupService {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async board(_actor: FollowupActor, query: FollowupBoardQuery): Promise<FollowupBoardDto> {
    const persons = await this.loadPeople(query.groupId);
    const byStage = new Map<FollowupStage, FollowupPersonDto[]>();

    for (const person of persons) {
      const lane = byStage.get(person.stage) ?? [];
      lane.push(person);
      byStage.set(person.stage, lane);
    }

    const stages = FOLLOWUP_STAGES.map((stage) => {
      const lane = byStage.get(stage) ?? [];
      lane.sort((a, b) => b.dwellDays - a.dwellDays || a.displayName.localeCompare(b.displayName));
      return { stage, count: lane.length, people: lane };
    });

    return {
      stages,
      total: stages.reduce((total, lane) => total + lane.count, 0),
    };
  }

  async overdue(_actor: FollowupActor): Promise<OverdueFollowupListDto> {
    const persons = await this.loadPeople(undefined);
    const items = persons
      .flatMap((person) => {
        const overdue = toOverdueFollowup(person);
        return overdue ? [overdue] : [];
      })
      .sort(
        (a, b) =>
          (b.overdueDays ?? 0) - (a.overdueDays ?? 0) || a.displayName.localeCompare(b.displayName),
      );

    return { items };
  }

  async updateStage(actor: FollowupActor, personId: UUID, stage: FollowupStage): Promise<void> {
    if (!isFollowupStage(stage)) {
      throw followupHttpError(400, 'INVALID_FOLLOWUP_STAGE', 'stage is not a valid followup stage');
    }

    await this.db.transaction(async (transaction) => {
      const updated = await transaction
        .update(people)
        .set({
          followupStage: stage,
          updatedAt: this.now(),
          rowVersion: sql`${people.rowVersion} + 1`,
        })
        .where(and(eq(people.id, personId), eq(people.status, 'active'), isNull(people.archivedAt)))
        .returning({ id: people.id });

      if (updated.length === 0) {
        throw followupHttpError(404, 'FOLLOWUP_PERSON_NOT_FOUND', 'Person not found');
      }

      await transaction.insert(auditEvents).values({
        actorUserId: actor.userId,
        action: FOLLOWUP_STAGE_AUDIT_ACTION,
        entity: 'people',
        entityId: personId,
        field: FOLLOWUP_STAGE_AUDIT_FIELD,
        ip: actor.ip,
      });
    });
  }

  private async loadPeople(groupId: UUID | undefined): Promise<FollowupPersonDto[]> {
    const stageChangedAt = sql<Date | null>`coalesce(
      (
        select max(${auditEvents.createdAt}) from ${auditEvents}
        where ${auditEvents.entity} = 'people'
          and ${auditEvents.entityId} = ${people.id}
          and ${auditEvents.field} = ${FOLLOWUP_STAGE_AUDIT_FIELD}
      ),
      ${people.updatedAt}
    )`;
    const conditions = [
      eq(people.status, 'active'),
      isNull(people.archivedAt),
      // Regular members default to new_contact; only show them once they were
      // explicitly moved through the pipeline. Gospel friends are always shown.
      or(eq(people.personType, 'gospel_friend'), sql`${people.followupStage} <> 'new_contact'`)!,
    ];

    if (groupId) {
      conditions.push(
        sql<boolean>`exists (
          select 1 from ${groupMemberships}
          where ${groupMemberships.personId} = ${people.id}
            and ${groupMemberships.groupId} = ${groupId}
            and (${groupMemberships.validTo} is null or ${groupMemberships.validTo} >= current_date)
        )`,
      );
    }

    const rows: FollowupPersonRow[] = await this.db
      .select({
        personId: people.id,
        displayName: people.displayName,
        stage: people.followupStage,
        stageChangedAt,
      })
      .from(people)
      .where(and(...conditions));
    const persons = rows.flatMap((row): FollowupPersonRow[] =>
      isFollowupStage(row.stage) ? [row] : [],
    );

    if (persons.length === 0) {
      return [];
    }

    const personIds = persons.map((row) => row.personId);
    const [membershipRows, leaderRows] = await Promise.all([
      this.db
        .select({
          personId: groupMemberships.personId,
          groupId: groupMemberships.groupId,
          groupName: groups.name,
        })
        .from(groupMemberships)
        .innerJoin(groups, eq(groupMemberships.groupId, groups.id))
        .where(
          and(
            inArray(groupMemberships.personId, personIds),
            eq(groups.status, 'active'),
            sql`${groupMemberships.validTo} is null or ${groupMemberships.validTo} >= current_date`,
          ),
        ),
      this.db
        .select({
          groupId: groupMemberships.groupId,
          userId: userAccounts.id,
          displayName: people.displayName,
        })
        .from(groupMemberships)
        .innerJoin(people, eq(groupMemberships.personId, people.id))
        .leftJoin(userAccounts, eq(userAccounts.personId, groupMemberships.personId))
        .where(
          and(
            eq(groupMemberships.memberRole, 'leader'),
            sql`${groupMemberships.validTo} is null or ${groupMemberships.validTo} >= current_date`,
          ),
        ),
    ]);
    const groupsByPerson = new Map<UUID, { groupId: UUID; groupName: string }[]>();

    for (const membership of membershipRows) {
      const entries = groupsByPerson.get(membership.personId) ?? [];
      entries.push({ groupId: membership.groupId, groupName: membership.groupName });
      groupsByPerson.set(membership.personId, entries);
    }

    const leadersByGroup = new Map<UUID, FollowupWorkerDto[]>();

    for (const leader of leaderRows) {
      const workers = leadersByGroup.get(leader.groupId) ?? [];
      workers.push({ userId: leader.userId, displayName: leader.displayName });
      leadersByGroup.set(leader.groupId, workers);
    }

    const now = this.now();

    return persons.map((row) => {
      const memberships = groupsByPerson.get(row.personId) ?? [];
      const seenWorkers = new Set<string>();
      const responsibleWorkers: FollowupWorkerDto[] = [];

      for (const membership of memberships) {
        for (const worker of leadersByGroup.get(membership.groupId) ?? []) {
          const key = worker.userId ?? `name:${worker.displayName}`;

          if (!seenWorkers.has(key)) {
            seenWorkers.add(key);
            responsibleWorkers.push(worker);
          }
        }
      }

      const stageChangedAtIso =
        row.stageChangedAt === null ? null : new Date(row.stageChangedAt).toISOString();

      return {
        personId: row.personId,
        displayName: row.displayName,
        stage: row.stage as FollowupStage,
        dwellDays: computeDwellDays(stageChangedAtIso, now),
        stageChangedAt: stageChangedAtIso,
        responsibleWorkers,
        groupNames: memberships.map((membership) => membership.groupName),
      };
    });
  }
}

export class LazyDatabaseFollowupService implements FollowupService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseFollowupService | null = null;

  board(actor: FollowupActor, query: FollowupBoardQuery): Promise<FollowupBoardDto> {
    return this.getService().board(actor, query);
  }

  overdue(actor: FollowupActor): Promise<OverdueFollowupListDto> {
    return this.getService().overdue(actor);
  }

  updateStage(actor: FollowupActor, personId: UUID, stage: FollowupStage): Promise<void> {
    return this.getService().updateStage(actor, personId, stage);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseFollowupService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseFollowupService(this.connection.db);
    }

    return this.service;
  }
}
