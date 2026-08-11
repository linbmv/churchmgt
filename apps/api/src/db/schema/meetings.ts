import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { groups } from './groups';
import { userAccounts } from './identity';
import { people } from './people';

export const meetingSeries = pgTable(
  'meeting_series',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    meetingType: text('meeting_type').notNull(),
    recurrence: jsonb('recurrence')
      .$type<{
        freq: 'weekly' | 'monthly';
        interval?: number;
        day?: number;
        time: string;
      }>()
      .notNull(),
    location: text('location'),
    active: boolean('active').default(true).notNull(),
  },
  (table) => [
    check(
      'meeting_series_meeting_type_check',
      sql`${table.meetingType} in ('sunday', 'prayer', 'small_group', 'gospel', 'special')`,
    ),
  ],
);

export const meetingTargetGroups = pgTable(
  'meeting_target_groups',
  {
    seriesId: uuid('series_id')
      .notNull()
      .references(() => meetingSeries.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.seriesId, table.groupId] }),
    index('meeting_target_groups_group_id_idx').on(table.groupId),
  ],
);

export const meetings = pgTable(
  'meetings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seriesId: uuid('series_id').references(() => meetingSeries.id, { onDelete: 'set null' }),
    meetingType: text('meeting_type').notNull(),
    title: text('title').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    location: text('location'),
    speaker: text('speaker'),
    scripture: text('scripture'),
    theme: text('theme'),
    rosterMode: text('roster_mode').notNull(),
    status: text('status').default('planned').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'meetings_meeting_type_check',
      sql`${table.meetingType} in ('sunday', 'prayer', 'small_group', 'gospel', 'special')`,
    ),
    check(
      'meetings_roster_mode_check',
      sql`${table.rosterMode} in ('all', 'groups', 'invite_list', 'open')`,
    ),
    check(
      'meetings_status_check',
      sql`${table.status} in ('planned', 'ongoing', 'done', 'cancelled')`,
    ),
    index('meetings_series_id_idx').on(table.seriesId),
    index('meetings_scheduled_at_idx').on(table.scheduledAt),
  ],
);

export const meetingRoster = pgTable(
  'meeting_roster',
  {
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.meetingId, table.personId] }),
    check('meeting_roster_source_check', sql`${table.source} in ('group', 'invited', 'walk_in')`),
    index('meeting_roster_person_id_idx').on(table.personId),
  ],
);

export const attendance = pgTable(
  'attendance',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    method: text('method').notNull(),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    recordedBy: uuid('recorded_by')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'restrict' }),
    onBehalfOf: uuid('on_behalf_of').references(() => people.id, { onDelete: 'set null' }),
    idempotencyKey: text('idempotency_key').notNull(),
  },
  (table) => [
    check('attendance_status_check', sql`${table.status} in ('present', 'absent', 'leave')`),
    check(
      'attendance_method_check',
      sql`${table.method} in ('qr', 'roll_call', 'self', 'proxy', 'quick_reg')`,
    ),
    unique('attendance_idempotency_key_unique').on(table.idempotencyKey),
    unique('attendance_meeting_id_person_id_unique').on(table.meetingId, table.personId),
    index('attendance_person_id_idx').on(table.personId),
    index('attendance_recorded_by_idx').on(table.recordedBy),
  ],
);
