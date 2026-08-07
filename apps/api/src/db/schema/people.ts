import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const people = pgTable(
  'people',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    displayName: text('display_name').notNull(),
    gender: text('gender'),
    personType: text('person_type').default('member').notNull(),
    pinyinFull: text('pinyin_full'),
    pinyinInitials: text('pinyin_initials'),
    status: text('status').default('active').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    followupStage: text('followup_stage').default('new_contact'),
    rowVersion: integer('row_version').default(1).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('people_person_type_check', sql`${table.personType} in ('member', 'gospel_friend')`),
    check('people_followup_stage_check', sql`${table.followupStage} in ('new_contact','contacted','attending','baptized','member','inactive')`),
    index('people_pinyin_full_gin').using('gin', table.pinyinFull.op('gin_trgm_ops')),
    index('people_pinyin_initials_gin').using('gin', table.pinyinInitials.op('gin_trgm_ops')),
  ],
);

export const personPrivate = pgTable('person_private', {
  personId: uuid('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  birthDate: date('birth_date'),
  email: text('email'),
  address: text('address'),
  addressDetail: text('address_detail'),
  photoKey: text('photo_key'),
});

export const personPhones = pgTable(
  'person_phones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    label: text('label'),
    isPrimary: boolean('is_primary').default(false).notNull(),
  },
  (table) => [
    index('person_phones_person_id_idx').on(table.personId),
    uniqueIndex('person_phones_one_primary_per_person')
      .on(table.personId)
      .where(sql`${table.isPrimary} = true`),
  ],
);

export const pastoralProfiles = pgTable('pastoral_profiles', {
  personId: uuid('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  baptismDate: date('baptism_date'),
  salvationSummary: text('salvation_summary'),
  spiritualStatus: text('spiritual_status'),
  notes: text('notes'),
});
