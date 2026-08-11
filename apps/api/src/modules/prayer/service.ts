import {
  PRAYER_VISIBILITIES,
  type CreatePrayerItemDto,
  type PrayerVisibility,
  type UpdatePrayerItemDto,
  type UUID,
} from '@pacams/shared';
import { asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { people, prayerItems, prayerUpdates, userAccounts } from '../../db/schema';
import { canManagePrayerItem, isPrayerAdministrator, isPrayerWorker } from './access';
import type { PrayerActor, PrayerItemDto, PrayerService, PrayerUpdateDto } from './types';

export function prayerHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function assertVisibility(value: string): asserts value is PrayerVisibility {
  if (!PRAYER_VISIBILITIES.includes(value as PrayerVisibility)) {
    throw prayerHttpError(400, 'INVALID_PRAYER_VISIBILITY', 'visibility is not supported');
  }
}

function normalizeContent(content: string | null | undefined): string | null {
  const trimmed = content?.trim();
  return trimmed ? trimmed : null;
}

/** True when the actor shares an active group with the item author. */
function sharedGroupCondition(actor: PrayerActor): SQL {
  return sql<boolean>`exists (
    select 1
    from user_accounts author_account
    inner join group_memberships author_membership
      on author_membership.person_id = author_account.person_id
    inner join group_memberships actor_membership
      on actor_membership.group_id = author_membership.group_id
    where author_account.id = ${prayerItems.authorId}
      and actor_membership.person_id = ${actor.personId}
      and (author_membership.valid_to is null or author_membership.valid_to >= current_date)
      and (actor_membership.valid_to is null or actor_membership.valid_to >= current_date)
  )`;
}

export function buildPrayerVisibilityCondition(actor: PrayerActor): SQL {
  if (isPrayerAdministrator(actor)) {
    return sql<boolean>`true`;
  }

  const conditions: SQL[] = [
    eq(prayerItems.visibility, 'all'),
    eq(prayerItems.authorId, actor.userId),
    sql<boolean>`(${eq(prayerItems.visibility, 'group')} and ${sharedGroupCondition(actor)})`,
  ];

  if (isPrayerWorker(actor)) {
    conditions.push(eq(prayerItems.visibility, 'workers'));
  }

  return or(...conditions) ?? sql<boolean>`false`;
}

type PrayerItemRow = typeof prayerItems.$inferSelect;
type PrayerUpdateRow = typeof prayerUpdates.$inferSelect;

export class DatabasePrayerService implements PrayerService {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(actor: PrayerActor): Promise<PrayerItemDto[]> {
    const rows = await this.db
      .select()
      .from(prayerItems)
      .where(buildPrayerVisibilityCondition(actor))
      .orderBy(desc(prayerItems.createdAt), desc(prayerItems.id));

    return this.hydrate(rows);
  }

  async create(actor: PrayerActor, input: CreatePrayerItemDto): Promise<PrayerItemDto> {
    const title = input.title.trim();

    if (!title) {
      throw prayerHttpError(400, 'PRAYER_TITLE_REQUIRED', 'title must not be empty');
    }

    const visibility = input.visibility ?? 'workers';
    assertVisibility(visibility);

    const [created] = await this.db
      .insert(prayerItems)
      .values({
        authorId: actor.userId,
        title,
        content: normalizeContent(input.content),
        visibility,
      })
      .returning();

    if (!created) {
      throw prayerHttpError(500, 'PRAYER_CREATE_FAILED', 'Prayer item could not be created');
    }

    const [result] = await this.hydrate([created]);

    if (!result) {
      throw prayerHttpError(500, 'PRAYER_CREATE_FAILED', 'Prayer item could not be loaded');
    }

    return result;
  }

  async update(actor: PrayerActor, id: UUID, input: UpdatePrayerItemDto): Promise<PrayerItemDto> {
    const current = await this.requireItem(id);

    if (!canManagePrayerItem(actor, current.authorId)) {
      throw prayerHttpError(
        403,
        'PRAYER_MANAGE_FORBIDDEN',
        'Only the author or an administrator can modify this prayer item',
      );
    }

    const changes: Partial<typeof prayerItems.$inferInsert> = {};

    if (input.title !== undefined) {
      const title = input.title.trim();

      if (!title) {
        throw prayerHttpError(400, 'PRAYER_TITLE_REQUIRED', 'title must not be empty');
      }

      changes.title = title;
    }

    if (input.content !== undefined) {
      changes.content = normalizeContent(input.content);
    }

    if (input.visibility !== undefined) {
      assertVisibility(input.visibility);
      changes.visibility = input.visibility;
    }

    if (input.isAnswered !== undefined && input.isAnswered !== current.isAnswered) {
      changes.isAnswered = input.isAnswered;
      changes.answeredAt = input.isAnswered ? this.now() : null;
    }

    if (Object.keys(changes).length === 0) {
      const [unchanged] = await this.hydrate([current]);
      return unchanged!;
    }

    changes.updatedAt = this.now();

    const [updated] = await this.db
      .update(prayerItems)
      .set(changes)
      .where(eq(prayerItems.id, id))
      .returning();

    if (!updated) {
      throw prayerHttpError(404, 'PRAYER_ITEM_NOT_FOUND', 'Prayer item not found');
    }

    const [result] = await this.hydrate([updated]);

    if (!result) {
      throw prayerHttpError(500, 'PRAYER_UPDATE_FAILED', 'Prayer item could not be loaded');
    }

    return result;
  }

  async markAnswered(actor: PrayerActor, id: UUID): Promise<PrayerItemDto> {
    return this.update(actor, id, { isAnswered: true });
  }

  async remove(actor: PrayerActor, id: UUID): Promise<void> {
    const current = await this.requireItem(id);

    if (!canManagePrayerItem(actor, current.authorId)) {
      throw prayerHttpError(
        403,
        'PRAYER_MANAGE_FORBIDDEN',
        'Only the author or an administrator can delete this prayer item',
      );
    }

    await this.db.delete(prayerItems).where(eq(prayerItems.id, id));
  }

  async addUpdate(actor: PrayerActor, prayerId: UUID, content: string): Promise<PrayerUpdateDto> {
    const normalized = content.trim();

    if (!normalized) {
      throw prayerHttpError(400, 'PRAYER_UPDATE_CONTENT_REQUIRED', 'content must not be empty');
    }

    const item = await this.requireItem(prayerId);
    await this.assertCanView(actor, item);

    const [created] = await this.db
      .insert(prayerUpdates)
      .values({ prayerId, authorId: actor.userId, content: normalized })
      .returning();

    if (!created) {
      throw prayerHttpError(500, 'PRAYER_UPDATE_FAILED', 'Prayer update could not be created');
    }

    await this.db
      .update(prayerItems)
      .set({ updatedAt: this.now() })
      .where(eq(prayerItems.id, prayerId));

    const names = await this.authorNames([created.authorId]);

    return this.toUpdateDto(created, names);
  }

  private async requireItem(id: UUID): Promise<PrayerItemRow> {
    const [item] = await this.db.select().from(prayerItems).where(eq(prayerItems.id, id)).limit(1);

    if (!item) {
      throw prayerHttpError(404, 'PRAYER_ITEM_NOT_FOUND', 'Prayer item not found');
    }

    return item;
  }

  private async assertCanView(actor: PrayerActor, item: PrayerItemRow): Promise<void> {
    if (isPrayerAdministrator(actor) || item.authorId === actor.userId) {
      return;
    }

    if (item.visibility === 'all') {
      return;
    }

    if (item.visibility === 'workers') {
      if (isPrayerWorker(actor)) {
        return;
      }

      throw prayerHttpError(403, 'PRAYER_ITEM_FORBIDDEN', 'This prayer item is not visible to you');
    }

    const [visible] = await this.db
      .select({ id: prayerItems.id })
      .from(prayerItems)
      .where(sql`${eq(prayerItems.id, item.id)} and ${sharedGroupCondition(actor)}`)
      .limit(1);

    if (!visible) {
      throw prayerHttpError(403, 'PRAYER_ITEM_FORBIDDEN', 'This prayer item is not visible to you');
    }
  }

  private async authorNames(authorIds: readonly (UUID | null)[]): Promise<Map<UUID, string>> {
    const ids = [...new Set(authorIds.filter((id): id is UUID => id !== null))];

    if (ids.length === 0) {
      return new Map();
    }

    const rows = await this.db
      .select({ userId: userAccounts.id, displayName: people.displayName })
      .from(userAccounts)
      .innerJoin(people, eq(userAccounts.personId, people.id))
      .where(inArray(userAccounts.id, ids));

    return new Map(rows.map((row) => [row.userId, row.displayName]));
  }

  private toUpdateDto(row: PrayerUpdateRow, names: Map<UUID, string>): PrayerUpdateDto {
    return {
      id: row.id,
      prayerId: row.prayerId,
      authorId: row.authorId,
      authorName: row.authorId ? (names.get(row.authorId) ?? null) : null,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async hydrate(rows: readonly PrayerItemRow[]): Promise<PrayerItemDto[]> {
    if (rows.length === 0) {
      return [];
    }

    const itemIds = rows.map((item) => item.id);
    const updateRows = await this.db
      .select()
      .from(prayerUpdates)
      .where(inArray(prayerUpdates.prayerId, itemIds))
      .orderBy(asc(prayerUpdates.createdAt), asc(prayerUpdates.id));
    const names = await this.authorNames([
      ...rows.map((item) => item.authorId),
      ...updateRows.map((update) => update.authorId),
    ]);
    const updatesByItem = new Map<UUID, PrayerUpdateDto[]>();

    for (const update of updateRows) {
      const updates = updatesByItem.get(update.prayerId) ?? [];
      updates.push(this.toUpdateDto(update, names));
      updatesByItem.set(update.prayerId, updates);
    }

    return rows.map((item) => {
      assertVisibility(item.visibility);

      return {
        id: item.id,
        authorId: item.authorId,
        authorName: item.authorId ? (names.get(item.authorId) ?? null) : null,
        title: item.title,
        content: item.content,
        visibility: item.visibility,
        isAnswered: item.isAnswered,
        answeredAt: item.answeredAt ? item.answeredAt.toISOString() : null,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
        updates: updatesByItem.get(item.id) ?? [],
      };
    });
  }
}

export class LazyDatabasePrayerService implements PrayerService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabasePrayerService | null = null;

  list(actor: PrayerActor): Promise<PrayerItemDto[]> {
    return this.getService().list(actor);
  }

  create(actor: PrayerActor, input: CreatePrayerItemDto): Promise<PrayerItemDto> {
    return this.getService().create(actor, input);
  }

  update(actor: PrayerActor, id: UUID, input: UpdatePrayerItemDto): Promise<PrayerItemDto> {
    return this.getService().update(actor, id, input);
  }

  markAnswered(actor: PrayerActor, id: UUID): Promise<PrayerItemDto> {
    return this.getService().markAnswered(actor, id);
  }

  remove(actor: PrayerActor, id: UUID): Promise<void> {
    return this.getService().remove(actor, id);
  }

  addUpdate(actor: PrayerActor, prayerId: UUID, content: string): Promise<PrayerUpdateDto> {
    return this.getService().addUpdate(actor, prayerId, content);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabasePrayerService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabasePrayerService(this.connection.db);
    }

    return this.service;
  }
}
