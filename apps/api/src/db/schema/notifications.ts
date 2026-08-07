import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userAccounts } from './identity';

export const notificationPrefs = pgTable('notification_prefs', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => userAccounts.id, { onDelete: 'cascade' }),
  emailEnabled: boolean('email_enabled').default(true).notNull(),
  scheduleReminderDays: integer('schedule_reminder_days').default(2).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
});

export const notificationLog = pgTable(
  'notification_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => userAccounts.id, { onDelete: 'set null' }),
    channel: text('channel').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload'),
    status: text('status').notNull().default('pending'),
    errorMsg: text('error_msg'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('notification_log_channel_check', sql`${table.channel} in ('email','stub')`),
    check('notification_log_status_check', sql`${table.status} in ('pending','sent','failed')`),
    index('notification_log_user_id_idx').on(table.userId),
    index('notification_log_status_idx').on(table.status),
  ],
);
