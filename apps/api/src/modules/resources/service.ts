import type {
  ResourceLinkKind,
  ResourceType,
  BrokenResourceLinkReportDto,
  CreateResourceRequestDto,
  ResourceCardDto,
  ResourceLinkDto,
  ResourceLinkInputDto,
  ResourceListQueryDto,
  ResourceVisibility,
  UpdateResourceRequestDto,
  UUID,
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
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { meetings, resourceLinks, resources } from '../../db/schema';
import { canReadWorkerResources } from './access';
import type {
  BrokenResourceLinkListItem,
  ResourceActor,
  ResourceListResponse,
  ResourcesService,
} from './types';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export function resourceHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function normalizeNullableText(value: string | null): string | null {
  return value?.trim() || null;
}

function normalizeTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

function normalizeLinks(inputs: readonly ResourceLinkInputDto[]): ResourceLinkInputDto[] {
  const ids = inputs.flatMap((link) => (link.id ? [link.id] : []));

  if (new Set(ids).size !== ids.length) {
    throw resourceHttpError(400, 'DUPLICATE_RESOURCE_LINK_ID', 'Resource link ids must be unique');
  }

  return inputs.map((link) => {
    const url = link.url.trim();

    if (!url) {
      throw resourceHttpError(400, 'INVALID_RESOURCE_LINK_URL', 'Resource link URL is required');
    }

    return {
      ...(link.id ? { id: link.id } : {}),
      kind: link.kind,
      url,
      label: normalizeNullableText(link.label ?? null),
    };
  });
}

function toResourceCard(
  row: typeof resources.$inferSelect,
  links: readonly (typeof resourceLinks.$inferSelect)[],
): ResourceCardDto {
  return {
    id: row.id,
    title: row.title,
    resourceType: row.resourceType as ResourceType,
    speakerAuthor: row.speakerAuthor,
    resourceDate: row.resourceDate,
    scripture: row.scripture,
    summary: row.summary,
    tags: row.tags,
    visibility: row.visibility as ResourceVisibility,
    meetingId: row.meetingId,
    links: links.map<ResourceLinkDto>((link) => ({
      id: link.id,
      resourceId: link.resourceId,
      kind: link.kind as ResourceLinkKind,
      url: link.url,
      label: link.label,
      brokenReportedAt: link.brokenReportedAt?.toISOString() ?? null,
    })),
  };
}

export class DatabaseResourcesService implements ResourcesService {
  constructor(private readonly db: Database) {}

  async list(actor: ResourceActor, query: ResourceListQueryDto): Promise<ResourceListResponse> {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Math.trunc(query.pageSize ?? DEFAULT_PAGE_SIZE)),
    );
    const conditions: SQL[] = [];
    const search = query.q?.trim();

    if (!canReadWorkerResources(actor)) {
      conditions.push(eq(resources.visibility, 'all'));
    }

    if (query.visibility) {
      conditions.push(eq(resources.visibility, query.visibility));
    }

    if (search) {
      const pattern = `%${escapeLike(search)}%`;
      conditions.push(
        or(
          ilike(resources.title, pattern),
          ilike(resources.speakerAuthor, pattern),
          ilike(resources.scripture, pattern),
          ilike(resources.summary, pattern),
        )!,
      );
    }

    if (query.type) conditions.push(eq(resources.resourceType, query.type));
    if (query.speaker?.trim()) {
      conditions.push(ilike(resources.speakerAuthor, `%${escapeLike(query.speaker.trim())}%`));
    }
    if (query.scripture?.trim()) {
      conditions.push(ilike(resources.scripture, `%${escapeLike(query.scripture.trim())}%`));
    }
    if (query.tag?.trim()) {
      conditions.push(sql`${query.tag.trim()} = any(${resources.tags})`);
    }
    if (query.from) conditions.push(gte(resources.resourceDate, query.from));
    if (query.to) conditions.push(lte(resources.resourceDate, query.to));
    if (query.meeting) conditions.push(eq(resources.meetingId, query.meeting));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, resourceRows] = await Promise.all([
      this.db.select({ value: count() }).from(resources).where(where),
      this.db
        .select()
        .from(resources)
        .where(where)
        .orderBy(
          sql`${resources.resourceDate} desc nulls last`,
          asc(resources.title),
          asc(resources.id),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);
    const resourceIds = resourceRows.map((resource) => resource.id);
    const linkRows =
      resourceIds.length === 0
        ? []
        : await this.db
            .select()
            .from(resourceLinks)
            .where(inArray(resourceLinks.resourceId, resourceIds))
            .orderBy(asc(resourceLinks.resourceId), asc(resourceLinks.id));
    const linksByResource = new Map<UUID, (typeof resourceLinks.$inferSelect)[]>();

    for (const link of linkRows) {
      const links = linksByResource.get(link.resourceId) ?? [];
      links.push(link);
      linksByResource.set(link.resourceId, links);
    }

    const total = totalRows[0]?.value ?? 0;
    return {
      items: resourceRows.map((resource) =>
        toResourceCard(resource, linksByResource.get(resource.id) ?? []),
      ),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async get(actor: ResourceActor, id: UUID): Promise<ResourceCardDto> {
    const [resource] = await this.db.select().from(resources).where(eq(resources.id, id)).limit(1);

    if (!resource || (resource.visibility === 'workers' && !canReadWorkerResources(actor))) {
      throw resourceHttpError(404, 'RESOURCE_NOT_FOUND', 'Resource not found');
    }

    const links = await this.db
      .select()
      .from(resourceLinks)
      .where(eq(resourceLinks.resourceId, id))
      .orderBy(asc(resourceLinks.id));
    return toResourceCard(resource, links);
  }

  async create(input: CreateResourceRequestDto): Promise<ResourceCardDto> {
    const title = input.title.trim();
    const links = normalizeLinks(input.links ?? []);

    if (!title) {
      throw resourceHttpError(400, 'INVALID_RESOURCE_TITLE', 'Resource title is required');
    }

    if (input.meetingId) await this.requireMeeting(input.meetingId);

    const resourceId = await this.db.transaction(async (transaction) => {
      const [created] = await transaction
        .insert(resources)
        .values({
          title,
          resourceType: input.resourceType,
          speakerAuthor: normalizeNullableText(input.speakerAuthor ?? null),
          resourceDate: input.resourceDate ?? null,
          scripture: normalizeNullableText(input.scripture ?? null),
          summary: normalizeNullableText(input.summary ?? null),
          tags: normalizeTags(input.tags ?? []),
          visibility: input.visibility ?? 'all',
          meetingId: input.meetingId ?? null,
        })
        .returning({ id: resources.id });

      if (!created) {
        throw resourceHttpError(500, 'RESOURCE_CREATE_FAILED', 'Resource could not be created');
      }

      if (links.length > 0) {
        await transaction.insert(resourceLinks).values(
          links.map((link) => ({
            ...(link.id ? { id: link.id } : {}),
            resourceId: created.id,
            kind: link.kind,
            url: link.url,
            label: link.label ?? null,
          })),
        );
      }

      return created.id;
    });

    return this.get({ roles: ['super_admin'] }, resourceId);
  }

  async update(id: UUID, input: UpdateResourceRequestDto): Promise<ResourceCardDto> {
    await this.requireResource(id);
    if (input.meetingId) await this.requireMeeting(input.meetingId);

    const links = input.links === undefined ? undefined : normalizeLinks(input.links);
    const changes: Partial<typeof resources.$inferInsert> = {};

    if (input.title !== undefined) {
      const title = input.title.trim();
      if (!title) {
        throw resourceHttpError(400, 'INVALID_RESOURCE_TITLE', 'Resource title is required');
      }
      changes.title = title;
    }
    if (input.resourceType !== undefined) changes.resourceType = input.resourceType;
    if (input.speakerAuthor !== undefined) {
      changes.speakerAuthor = normalizeNullableText(input.speakerAuthor);
    }
    if (input.resourceDate !== undefined) changes.resourceDate = input.resourceDate;
    if (input.scripture !== undefined) changes.scripture = normalizeNullableText(input.scripture);
    if (input.summary !== undefined) changes.summary = normalizeNullableText(input.summary);
    if (input.tags !== undefined) changes.tags = normalizeTags(input.tags);
    if (input.visibility !== undefined) changes.visibility = input.visibility;
    if (input.meetingId !== undefined) changes.meetingId = input.meetingId;

    await this.db.transaction(async (transaction) => {
      if (Object.keys(changes).length > 0) {
        await transaction.update(resources).set(changes).where(eq(resources.id, id));
      }

      if (links !== undefined) {
        const existing = await transaction
          .select({ id: resourceLinks.id })
          .from(resourceLinks)
          .where(eq(resourceLinks.resourceId, id));
        const existingIds = new Set(existing.map((link) => link.id));
        const retainedIds = links.flatMap((link) => (link.id ? [link.id] : []));

        if (retainedIds.some((linkId) => !existingIds.has(linkId))) {
          throw resourceHttpError(
            400,
            'RESOURCE_LINK_NOT_OWNED',
            'Resource link does not belong to this resource',
          );
        }

        const removedIds = existing
          .map((link) => link.id)
          .filter((linkId) => !retainedIds.includes(linkId));
        if (removedIds.length > 0) {
          await transaction.delete(resourceLinks).where(inArray(resourceLinks.id, removedIds));
        }

        for (const link of links) {
          if (link.id) {
            await transaction
              .update(resourceLinks)
              .set({
                kind: link.kind,
                url: link.url,
                label: link.label ?? null,
                brokenReportedAt: null,
              })
              .where(and(eq(resourceLinks.id, link.id), eq(resourceLinks.resourceId, id)));
          } else {
            await transaction.insert(resourceLinks).values({
              resourceId: id,
              kind: link.kind,
              url: link.url,
              label: link.label ?? null,
            });
          }
        }
      }
    });

    return this.get({ roles: ['super_admin'] }, id);
  }

  async remove(id: UUID): Promise<void> {
    const removed = await this.db
      .delete(resources)
      .where(eq(resources.id, id))
      .returning({ id: resources.id });

    if (removed.length === 0) {
      throw resourceHttpError(404, 'RESOURCE_NOT_FOUND', 'Resource not found');
    }
  }

  async reportBroken(actor: ResourceActor, linkId: UUID): Promise<BrokenResourceLinkReportDto> {
    const [row] = await this.db
      .select({
        linkId: resourceLinks.id,
        resourceId: resourceLinks.resourceId,
        visibility: resources.visibility,
      })
      .from(resourceLinks)
      .innerJoin(resources, eq(resources.id, resourceLinks.resourceId))
      .where(eq(resourceLinks.id, linkId))
      .limit(1);

    if (!row || (row.visibility === 'workers' && !canReadWorkerResources(actor))) {
      throw resourceHttpError(404, 'RESOURCE_LINK_NOT_FOUND', 'Resource link not found');
    }

    const brokenReportedAt = new Date();
    const [updated] = await this.db
      .update(resourceLinks)
      .set({ brokenReportedAt })
      .where(eq(resourceLinks.id, linkId))
      .returning({ resourceId: resourceLinks.resourceId });

    if (!updated) {
      throw resourceHttpError(404, 'RESOURCE_LINK_NOT_FOUND', 'Resource link not found');
    }

    return {
      resourceId: updated.resourceId,
      linkId,
      brokenReportedAt: brokenReportedAt.toISOString(),
    };
  }

  async listBrokenReports(): Promise<BrokenResourceLinkListItem[]> {
    const rows = await this.db
      .select({
        id: resourceLinks.id,
        resourceId: resourceLinks.resourceId,
        resourceTitle: resources.title,
        kind: resourceLinks.kind,
        url: resourceLinks.url,
        label: resourceLinks.label,
        brokenReportedAt: resourceLinks.brokenReportedAt,
      })
      .from(resourceLinks)
      .innerJoin(resources, eq(resources.id, resourceLinks.resourceId))
      .where(isNotNull(resourceLinks.brokenReportedAt))
      .orderBy(desc(resourceLinks.brokenReportedAt), asc(resourceLinks.id));

    return rows.map((row) => ({
      id: row.id,
      resourceId: row.resourceId,
      resourceTitle: row.resourceTitle,
      kind: row.kind as ResourceLinkKind,
      url: row.url,
      label: row.label,
      brokenReportedAt: row.brokenReportedAt!.toISOString(),
    }));
  }

  private async requireResource(id: UUID): Promise<void> {
    const [resource] = await this.db
      .select({ id: resources.id })
      .from(resources)
      .where(eq(resources.id, id))
      .limit(1);

    if (!resource) {
      throw resourceHttpError(404, 'RESOURCE_NOT_FOUND', 'Resource not found');
    }
  }

  private async requireMeeting(id: UUID): Promise<void> {
    const [meeting] = await this.db
      .select({ id: meetings.id })
      .from(meetings)
      .where(eq(meetings.id, id))
      .limit(1);

    if (!meeting) {
      throw resourceHttpError(400, 'MEETING_NOT_FOUND', 'Meeting not found');
    }
  }
}

export class LazyDatabaseResourcesService implements ResourcesService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseResourcesService | null = null;

  list(actor: ResourceActor, query: ResourceListQueryDto): Promise<ResourceListResponse> {
    return this.getService().list(actor, query);
  }

  get(actor: ResourceActor, id: UUID): Promise<ResourceCardDto> {
    return this.getService().get(actor, id);
  }

  create(input: CreateResourceRequestDto): Promise<ResourceCardDto> {
    return this.getService().create(input);
  }

  update(id: UUID, input: UpdateResourceRequestDto): Promise<ResourceCardDto> {
    return this.getService().update(id, input);
  }

  remove(id: UUID): Promise<void> {
    return this.getService().remove(id);
  }

  reportBroken(actor: ResourceActor, linkId: UUID): Promise<BrokenResourceLinkReportDto> {
    return this.getService().reportBroken(actor, linkId);
  }

  listBrokenReports(): Promise<BrokenResourceLinkListItem[]> {
    return this.getService().listBrokenReports();
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseResourcesService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseResourcesService(this.connection.db);
    }

    return this.service;
  }
}
