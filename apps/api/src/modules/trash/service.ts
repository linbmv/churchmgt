import {
  TRASH_RETENTION_DAYS,
  type RestoreTrashItemResponseDto,
  type TrashItemDto,
  type UUID,
} from '@pacams/shared';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { createDatabase, type Database } from '../../db/client';
import type { TrashEntity, TrashService } from './types';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

const archivedPeople = pgTable('people', {
  id: uuid('id').primaryKey(),
  displayName: text('display_name').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

const archivedVisits = pgTable('visits', {
  id: uuid('id').primaryKey(),
  summary: text('summary').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

const archivedMeetings = pgTable('meetings', {
  id: uuid('id').primaryKey(),
  title: text('title').notNull(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
});

export function trashPurgeAt(archivedAt: Date): Date {
  return new Date(archivedAt.getTime() + TRASH_RETENTION_DAYS * DAY_MILLISECONDS);
}

export function isTrashRestorable(archivedAt: Date, now: Date): boolean {
  return now.getTime() <= trashPurgeAt(archivedAt).getTime();
}

export function trashHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function toTrashItem(
  entity: TrashEntity,
  row: { id: UUID; displayName: string; archivedAt: Date },
): TrashItemDto {
  return {
    id: row.id,
    entity,
    entityId: row.id,
    displayName: row.displayName,
    deletedAt: row.archivedAt.toISOString(),
    purgeAt: trashPurgeAt(row.archivedAt).toISOString(),
  };
}

export class DatabaseTrashService implements TrashService {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(): Promise<TrashItemDto[]> {
    const [personRows, visitRows, meetingRows] = await Promise.all([
      this.db
        .select({
          id: archivedPeople.id,
          displayName: archivedPeople.displayName,
          archivedAt: archivedPeople.archivedAt,
        })
        .from(archivedPeople)
        .where(isNotNull(archivedPeople.archivedAt))
        .orderBy(desc(archivedPeople.archivedAt), desc(archivedPeople.id)),
      this.db
        .select({
          id: archivedVisits.id,
          displayName: archivedVisits.summary,
          archivedAt: archivedVisits.archivedAt,
        })
        .from(archivedVisits)
        .where(isNotNull(archivedVisits.archivedAt))
        .orderBy(desc(archivedVisits.archivedAt), desc(archivedVisits.id)),
      this.db
        .select({
          id: archivedMeetings.id,
          displayName: archivedMeetings.title,
          archivedAt: archivedMeetings.archivedAt,
        })
        .from(archivedMeetings)
        .where(isNotNull(archivedMeetings.archivedAt))
        .orderBy(desc(archivedMeetings.archivedAt), desc(archivedMeetings.id)),
    ]);
    const items = [
      ...personRows.flatMap((row) =>
        row.archivedAt ? [toTrashItem('people', { ...row, archivedAt: row.archivedAt })] : [],
      ),
      ...visitRows.flatMap((row) =>
        row.archivedAt ? [toTrashItem('visits', { ...row, archivedAt: row.archivedAt })] : [],
      ),
      ...meetingRows.flatMap((row) =>
        row.archivedAt ? [toTrashItem('meetings', { ...row, archivedAt: row.archivedAt })] : [],
      ),
    ];

    return items.sort(
      (left, right) =>
        right.deletedAt.localeCompare(left.deletedAt) ||
        left.entity.localeCompare(right.entity) ||
        left.entityId.localeCompare(right.entityId),
    );
  }

  async restore(entity: TrashEntity, id: UUID): Promise<RestoreTrashItemResponseDto> {
    const archivedAt = await this.findArchivedAt(entity, id);
    const now = this.now();

    if (!isTrashRestorable(archivedAt, now)) {
      throw trashHttpError(
        410,
        'TRASH_RETENTION_EXPIRED',
        'The item is older than the 30-day restore window',
      );
    }

    const restored = await this.clearArchivedAt(entity, id);
    if (!restored) {
      throw trashHttpError(404, 'TRASH_ITEM_NOT_FOUND', 'Trash item not found');
    }

    return {
      id,
      entity,
      entityId: id,
      restoredAt: now.toISOString(),
    };
  }

  async purge(entity: TrashEntity, id: UUID): Promise<void> {
    const archivedAt = await this.findArchivedAt(entity, id);

    if (isTrashRestorable(archivedAt, this.now())) {
      throw trashHttpError(
        409,
        'TRASH_RETENTION_ACTIVE',
        'The item is still inside the 30-day restore window',
      );
    }

    const purged = await this.deleteArchived(entity, id);
    if (!purged) {
      throw trashHttpError(404, 'TRASH_ITEM_NOT_FOUND', 'Trash item not found');
    }
  }

  private async findArchivedAt(entity: TrashEntity, id: UUID): Promise<Date> {
    let archivedAt: Date | null | undefined;

    switch (entity) {
      case 'people': {
        const [row] = await this.db
          .select({ archivedAt: archivedPeople.archivedAt })
          .from(archivedPeople)
          .where(and(eq(archivedPeople.id, id), isNotNull(archivedPeople.archivedAt)))
          .limit(1);
        archivedAt = row?.archivedAt;
        break;
      }
      case 'visits': {
        const [row] = await this.db
          .select({ archivedAt: archivedVisits.archivedAt })
          .from(archivedVisits)
          .where(and(eq(archivedVisits.id, id), isNotNull(archivedVisits.archivedAt)))
          .limit(1);
        archivedAt = row?.archivedAt;
        break;
      }
      case 'meetings': {
        const [row] = await this.db
          .select({ archivedAt: archivedMeetings.archivedAt })
          .from(archivedMeetings)
          .where(and(eq(archivedMeetings.id, id), isNotNull(archivedMeetings.archivedAt)))
          .limit(1);
        archivedAt = row?.archivedAt;
        break;
      }
    }

    if (!archivedAt) {
      throw trashHttpError(404, 'TRASH_ITEM_NOT_FOUND', 'Trash item not found');
    }

    return archivedAt;
  }

  private async clearArchivedAt(entity: TrashEntity, id: UUID): Promise<boolean> {
    switch (entity) {
      case 'people':
        return (
          await this.db
            .update(archivedPeople)
            .set({ archivedAt: null })
            .where(and(eq(archivedPeople.id, id), isNotNull(archivedPeople.archivedAt)))
            .returning({ id: archivedPeople.id })
        ).length > 0;
      case 'visits':
        return (
          await this.db
            .update(archivedVisits)
            .set({ archivedAt: null })
            .where(and(eq(archivedVisits.id, id), isNotNull(archivedVisits.archivedAt)))
            .returning({ id: archivedVisits.id })
        ).length > 0;
      case 'meetings':
        return (
          await this.db
            .update(archivedMeetings)
            .set({ archivedAt: null })
            .where(and(eq(archivedMeetings.id, id), isNotNull(archivedMeetings.archivedAt)))
            .returning({ id: archivedMeetings.id })
        ).length > 0;
    }
  }

  private async deleteArchived(entity: TrashEntity, id: UUID): Promise<boolean> {
    switch (entity) {
      case 'people':
        return (
          await this.db
            .delete(archivedPeople)
            .where(and(eq(archivedPeople.id, id), isNotNull(archivedPeople.archivedAt)))
            .returning({ id: archivedPeople.id })
        ).length > 0;
      case 'visits':
        return (
          await this.db
            .delete(archivedVisits)
            .where(and(eq(archivedVisits.id, id), isNotNull(archivedVisits.archivedAt)))
            .returning({ id: archivedVisits.id })
        ).length > 0;
      case 'meetings':
        return (
          await this.db
            .delete(archivedMeetings)
            .where(and(eq(archivedMeetings.id, id), isNotNull(archivedMeetings.archivedAt)))
            .returning({ id: archivedMeetings.id })
        ).length > 0;
    }
  }
}

export class LazyDatabaseTrashService implements TrashService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseTrashService | null = null;

  list(): Promise<TrashItemDto[]> {
    return this.getService().list();
  }

  restore(entity: TrashEntity, id: UUID): Promise<RestoreTrashItemResponseDto> {
    return this.getService().restore(entity, id);
  }

  purge(entity: TrashEntity, id: UUID): Promise<void> {
    return this.getService().purge(entity, id);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseTrashService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseTrashService(this.connection.db);
    }

    return this.service;
  }
}
