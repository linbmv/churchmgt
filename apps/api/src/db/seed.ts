import { randomBytes } from 'node:crypto';

import { Role } from '@pacams/shared';
import { eq } from 'drizzle-orm';

import { createDatabase } from './client';
import { people, personPhones, roleAssignments, userAccounts } from './schema';
import { getPinyinFields } from '../lib/pinyin';
import { hashPassword } from '../modules/identity/password';

const INITIAL_ADMIN_PHONE = '88989678';
const INITIAL_ADMIN_NAME = 'Initial Super Admin';

async function seed(): Promise<void> {
  const connection = createDatabase(undefined, { allowUnscoped: true });

  try {
    const [existingAccount] = await connection.db
      .select({ id: userAccounts.id })
      .from(userAccounts)
      .where(eq(userAccounts.phone, INITIAL_ADMIN_PHONE))
      .limit(1);

    if (existingAccount) {
      console.log(`Initial super admin already exists: ${INITIAL_ADMIN_PHONE}`);
      return;
    }

    const initialPassword = randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(initialPassword);
    const pinyinFields = getPinyinFields(INITIAL_ADMIN_NAME);

    await connection.db.transaction(async (transaction) => {
      const [person] = await transaction
        .insert(people)
        .values({
          displayName: INITIAL_ADMIN_NAME,
          personType: 'member',
          ...pinyinFields,
        })
        .returning({ id: people.id });

      if (!person) {
        throw new Error('Failed to create the initial super admin person');
      }

      await transaction.insert(personPhones).values({
        personId: person.id,
        phone: INITIAL_ADMIN_PHONE,
        label: 'primary',
        isPrimary: true,
      });

      const [account] = await transaction
        .insert(userAccounts)
        .values({
          personId: person.id,
          phone: INITIAL_ADMIN_PHONE,
          passwordHash,
          mustChangePassword: true,
        })
        .returning({ id: userAccounts.id });

      if (!account) {
        throw new Error('Failed to create the initial super admin account');
      }

      await transaction.insert(roleAssignments).values({
        userId: account.id,
        role: Role.SuperAdmin,
      });
    });

    console.log(`Initial super admin phone: ${INITIAL_ADMIN_PHONE}`);
    console.log(`Initial super admin password: ${initialPassword}`);
    console.log('The initial super admin must change this password after login.');
  } finally {
    await connection.close();
  }
}

await seed();
