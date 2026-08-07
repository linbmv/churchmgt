import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userAccounts } from './identity';

export const prayerItems = pgTable(
  'prayer_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    authorId: uuid('author_id').references(() => userAccounts.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    content: text('content'),
    visibility: text('visibility').notNull().default('workers'),
    isAnswered: boolean('is_answered').default(false).notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('prayer_items_visibility_check', sql`${table.visibility} in ('all','group','workers')`),
    index('prayer_items_author_id_idx').on(table.authorId),
    index('prayer_items_visibility_idx').on(table.visibility),
  ],
);

export const prayerUpdates = pgTable(
  'prayer_updates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    prayerId: uuid('prayer_id')
      .notNull()
      .references(() => prayerItems.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => userAccounts.id, { onDelete: 'set null' }),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('prayer_updates_prayer_id_idx').on(table.prayerId),
  ],
);
