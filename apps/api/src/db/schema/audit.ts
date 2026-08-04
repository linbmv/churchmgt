import { index, inet, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { userAccounts } from './identity';

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'restrict' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: uuid('entity_id').notNull(),
    field: text('field'),
    ip: inet('ip').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('audit_events_actor_user_id_idx').on(table.actorUserId),
    index('audit_events_entity_idx').on(table.entity, table.entityId),
    index('audit_events_created_at_idx').on(table.createdAt),
  ],
);
