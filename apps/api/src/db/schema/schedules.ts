import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { people } from './people';
import { userAccounts } from './identity';

export const serviceSchedules = pgTable(
  'service_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    date: date('date').notNull(),
    serviceType: text('service_type').notNull(),
    position: text('position').notNull(),
    personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
    assignedBy: uuid('assigned_by').references(() => userAccounts.id, { onDelete: 'set null' }),
    status: text('status').default('pending'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('service_schedules_service_type_check', sql`${table.serviceType} in ('sunday_morning','friday_prayer','special')`),
    check('service_schedules_status_check', sql`${table.status} in ('pending','confirmed','swapped')`),
    index('service_schedules_date_idx').on(table.date),
    index('service_schedules_person_id_idx').on(table.personId),
    uniqueIndex('service_schedules_date_type_position_uniq').on(table.date, table.serviceType, table.position),
  ],
);

export const swapRequests = pgTable(
  'swap_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scheduleId: uuid('schedule_id')
      .notNull()
      .references(() => serviceSchedules.id, { onDelete: 'cascade' }),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id').references(() => userAccounts.id, { onDelete: 'set null' }),
    reason: text('reason'),
    status: text('status').default('pending'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('swap_requests_status_check', sql`${table.status} in ('pending','approved','rejected')`),
    index('swap_requests_schedule_id_idx').on(table.scheduleId),
    index('swap_requests_requester_id_idx').on(table.requesterId),
  ],
);
