import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import { Role } from '@pacams/shared';
import { eq } from 'drizzle-orm';

import { createDatabase } from './client';
import { people, personPhones, roleAssignments, userAccounts } from './schema';
import { getPinyinFields } from '../lib/pinyin';
import { hashPassword } from '../modules/identity/password';

/**
 * Initial super admin seeding.
 *
 * The admin phone number is a login identifier and must never be hardcoded
 * (this repository may be public). It is injected via SEED_ADMIN_PHONE;
 * when unset, seeding is skipped with a warning and no account is created.
 * The initial password comes from SEED_ADMIN_PASSWORD when set; otherwise
 * a random one is generated and printed exactly once — clear the container
 * logs after first login. Either way the account must change its password
 * on first login.
 */
export interface SeedAdminConfig {
  phone: string;
  name: string;
  /** Null means: generate a random password and print it once. */
  password: string | null;
}

export type SeedAdminConfigResult =
  { ok: true; config: SeedAdminConfig } | { ok: false; warning: string };

export function resolveSeedAdminConfig(
  env: NodeJS.ProcessEnv = process.env,
): SeedAdminConfigResult {
  const phone = env.SEED_ADMIN_PHONE?.trim();
  if (!phone) {
    return {
      ok: false,
      warning:
        'SEED_ADMIN_PHONE is not set; skipping initial super admin creation. ' +
        'Set SEED_ADMIN_PHONE (and optionally SEED_ADMIN_PASSWORD) and restart to create it.',
    };
  }

  if (!/^\+?[0-9]{6,32}$/.test(phone)) {
    return {
      ok: false,
      warning:
        'SEED_ADMIN_PHONE is not a valid phone number; skipping initial super admin creation.',
    };
  }

  const password = env.SEED_ADMIN_PASSWORD?.trim() ? env.SEED_ADMIN_PASSWORD : null;
  if (password !== null && password.length < 12) {
    return {
      ok: false,
      warning:
        'SEED_ADMIN_PASSWORD must be at least 12 characters; skipping initial super admin creation.',
    };
  }

  return {
    ok: true,
    config: {
      phone,
      name: env.SEED_ADMIN_NAME?.trim() || 'Initial Super Admin',
      password,
    },
  };
}

function maskPhone(phone: string): string {
  return phone.length <= 4 ? '****' : `${phone.slice(0, 2)}****${phone.slice(-2)}`;
}

async function seed(): Promise<void> {
  const resolved = resolveSeedAdminConfig();
  if (!resolved.ok) {
    console.warn(`[seed] WARNING: ${resolved.warning}`);
    return;
  }

  const { phone, name, password } = resolved.config;
  const connection = createDatabase(undefined, { allowUnscoped: true });

  try {
    const [existingAccount] = await connection.db
      .select({ id: userAccounts.id })
      .from(userAccounts)
      .where(eq(userAccounts.phone, phone))
      .limit(1);

    if (existingAccount) {
      console.log(
        `[seed] Initial super admin already exists (${maskPhone(phone)}); nothing to do.`,
      );
      return;
    }

    const generated = password === null;
    const initialPassword = password ?? randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(initialPassword);
    const pinyinFields = getPinyinFields(name);

    await connection.db.transaction(async (transaction) => {
      const [person] = await transaction
        .insert(people)
        .values({
          displayName: name,
          personType: 'member',
          ...pinyinFields,
        })
        .returning({ id: people.id });

      if (!person) {
        throw new Error('Failed to create the initial super admin person');
      }

      await transaction.insert(personPhones).values({
        personId: person.id,
        phone,
        label: 'primary',
        isPrimary: true,
      });

      const [account] = await transaction
        .insert(userAccounts)
        .values({
          personId: person.id,
          phone,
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

    console.log(`[seed] Initial super admin created (${maskPhone(phone)}).`);
    if (generated) {
      console.log(`[seed] Initial super admin password (shown once): ${initialPassword}`);
      console.warn(
        '[seed] WARNING: copy the password now, log in and change it, then clear these container logs.',
      );
    }
    console.log('[seed] The initial super admin must change this password after login.');
  } finally {
    await connection.close();
  }
}

const isMainModule =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  await seed();
}
