import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  pgTable,
  primaryKey,
  text,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import { people } from './people';

export const groups = pgTable(
  'groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    parentId: uuid('parent_id').references((): AnyPgColumn => groups.id, {
      onDelete: 'set null',
    }),
    status: text('status').default('active').notNull(),
  },
  (table) => [
    check('groups_kind_check', sql`${table.kind} in ('district', 'serving', 'gospel', 'other')`),
    index('groups_parent_id_idx').on(table.parentId),
  ],
);

export const groupMemberships = pgTable(
  'group_memberships',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    memberRole: text('member_role').default('member').notNull(),
    validFrom: date('valid_from')
      .default(sql`current_date`)
      .notNull(),
    validTo: date('valid_to'),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.personId] }),
    check('group_memberships_member_role_check', sql`${table.memberRole} in ('leader', 'member')`),
    check(
      'group_memberships_valid_range_check',
      sql`${table.validTo} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
    index('group_memberships_person_id_idx').on(table.personId),
  ],
);
