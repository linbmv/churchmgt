import { sql } from 'drizzle-orm';
import { check, index, pgTable, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core';

import { people } from './people';

export const households = pgTable('households', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  address: text('address'),
});

export const householdMembers = pgTable(
  'household_members',
  {
    householdId: uuid('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.householdId, table.personId] }),
    check(
      'household_members_role_check',
      sql`${table.role} in ('head', 'spouse', 'child', 'elder')`,
    ),
    index('household_members_person_id_idx').on(table.personId),
  ],
);

export const personRelationships = pgTable(
  'person_relationships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    relatedId: uuid('related_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
  },
  (table) => [
    check(
      'person_relationships_distinct_people_check',
      sql`${table.subjectId} <> ${table.relatedId}`,
    ),
    check(
      'person_relationships_type_check',
      sql`${table.type} in ('spouse', 'parent', 'child', 'sibling')`,
    ),
    unique('person_relationships_subject_related_type_unique').on(
      table.subjectId,
      table.relatedId,
      table.type,
    ),
    index('person_relationships_related_id_idx').on(table.relatedId),
  ],
);
