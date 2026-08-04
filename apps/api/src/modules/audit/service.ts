import type {
  AuditEvent,
  AuditListResponseDto,
  AuditQueryDto,
  ISODate,
} from '@pacams/shared';
import { and, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { auditEvents } from '../../db/schema';
import type { AuditService } from './types';

export interface AuditDateBounds {
  from?: Date;
  toExclusive?: Date;
}

export function auditHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function parseIsoDate(value: ISODate, field: string): Date {
  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw auditHttpError(400, 'INVALID_AUDIT_DATE', `${field} must be a valid ISO date`);
  }

  return parsed;
}

export function auditDateBounds(query: Pick<AuditQueryDto, 'from' | 'to'>): AuditDateBounds {
  const from = query.from ? parseIsoDate(query.from, 'from') : undefined;
  const to = query.to ? parseIsoDate(query.to, 'to') : undefined;

  if (from && to && from > to) {
    throw auditHttpError(400, 'INVALID_AUDIT_RANGE', 'from must not be after to');
  }

  const toExclusive = to ? new Date(to) : undefined;
  if (toExclusive) toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);

  return {
    ...(from ? { from } : {}),
    ...(toExclusive ? { toExclusive } : {}),
  };
}

function toAuditEvent(row: typeof auditEvents.$inferSelect): AuditEvent {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

export class DatabaseAuditService implements AuditService {
  constructor(private readonly db: Database) {}

  async list(query: AuditQueryDto): Promise<AuditListResponseDto> {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(query.pageSize ?? 20)));
    const bounds = auditDateBounds(query);
    const conditions: SQL[] = [];

    if (query.entity) conditions.push(eq(auditEvents.entity, query.entity));
    if (query.actor) conditions.push(eq(auditEvents.actorUserId, query.actor));
    if (bounds.from) conditions.push(gte(auditEvents.createdAt, bounds.from));
    if (bounds.toExclusive) conditions.push(lt(auditEvents.createdAt, bounds.toExclusive));

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.db.select({ value: count() }).from(auditEvents).where(where),
      this.db
        .select()
        .from(auditEvents)
        .where(where)
        .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);

    return {
      items: rows.map(toAuditEvent),
      page,
      pageSize,
      total: Number(totalRows[0]?.value ?? 0),
    };
  }
}

export class LazyDatabaseAuditService implements AuditService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseAuditService | null = null;

  list(query: AuditQueryDto): Promise<AuditListResponseDto> {
    return this.getService().list(query);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseAuditService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseAuditService(this.connection.db);
    }

    return this.service;
  }
}
