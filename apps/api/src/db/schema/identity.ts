import { sql } from 'drizzle-orm';
import { boolean, check, date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { people } from './people';

export const userAccounts = pgTable('user_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  personId: uuid('person_id')
    .notNull()
    .unique()
    .references(() => people.id, { onDelete: 'restrict' }),
  phone: text('phone').notNull().unique(),
  passwordHash: text('password_hash'),
  mfaEnabled: boolean('mfa_enabled').default(false).notNull(),
  totpSecret: text('totp_secret'),
  mfaEnforcedAt: timestamp('mfa_enforced_at', { withTimezone: true }),
  mustChangePassword: boolean('must_change_password').default(true).notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

export const roleAssignments = pgTable(
  'role_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => userAccounts.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    scopeType: text('scope_type'),
    scopeId: uuid('scope_id'),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
  },
  (table) => [
    check(
      'role_assignments_role_check',
      sql`${table.role} in ('super_admin', 'admin', 'group_leader', 'member')`,
    ),
    check(
      'role_assignments_valid_range_check',
      sql`${table.validTo} is null or ${table.validFrom} is null or ${table.validTo} >= ${table.validFrom}`,
    ),
    index('role_assignments_user_id_idx').on(table.userId),
    index('role_assignments_scope_idx').on(table.scopeType, table.scopeId),
  ],
);
