import { sql } from 'drizzle-orm';
import { date, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userAccounts } from './identity';
import { people } from './people';

export const visits = pgTable(
  'visits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    occurredAt: date('occurred_at').notNull(),
    summary: text('summary').notNull(),
    tags: text('tags')
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    followUpNote: text('follow_up_note'),
    followUpAt: date('follow_up_at'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'restrict' }),
  },
  (table) => [
    index('visits_occurred_at_idx').on(table.occurredAt),
    index('visits_follow_up_at_idx').on(table.followUpAt),
    index('visits_created_by_idx').on(table.createdBy),
  ],
);

export const visitSubjects = pgTable(
  'visit_subjects',
  {
    visitId: uuid('visit_id')
      .notNull()
      .references(() => visits.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.visitId, table.personId] }),
    index('visit_subjects_person_id_idx').on(table.personId),
  ],
);

export const visitWorkers = pgTable(
  'visit_workers',
  {
    visitId: uuid('visit_id')
      .notNull()
      .references(() => visits.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.visitId, table.userId] }),
    index('visit_workers_user_id_idx').on(table.userId),
  ],
);
