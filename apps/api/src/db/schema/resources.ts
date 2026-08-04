import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { meetings } from './meetings';

export const resources = pgTable(
  'resources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    resourceType: text('resource_type').notNull(),
    speakerAuthor: text('speaker_author'),
    resourceDate: date('resource_date'),
    scripture: text('scripture'),
    summary: text('summary'),
    tags: text('tags')
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    visibility: text('visibility').default('all').notNull(),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
  },
  (table) => [
    check(
      'resources_resource_type_check',
      sql`${table.resourceType} in ('sermon', 'book', 'training', 'hymn')`,
    ),
    check('resources_visibility_check', sql`${table.visibility} in ('all', 'workers')`),
    index('resources_resource_date_idx').on(table.resourceDate),
    index('resources_meeting_id_idx').on(table.meetingId),
  ],
);

export const resourceLinks = pgTable(
  'resource_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    url: text('url').notNull(),
    label: text('label'),
    brokenReportedAt: timestamp('broken_reported_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'resource_links_kind_check',
      sql`${table.kind} in ('transcript', 'audio', 'video', 'ebook')`,
    ),
    index('resource_links_resource_id_idx').on(table.resourceId),
  ],
);
