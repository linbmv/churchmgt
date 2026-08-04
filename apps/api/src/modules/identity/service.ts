import { Role, type LoginRequestDto } from '@pacams/shared';
import { and, eq, isNull, lte, gte, or } from 'drizzle-orm';

import type { Database } from '../../db/client';
import { people, roleAssignments, userAccounts } from '../../db/schema';
import { hashPassword, verifyPassword } from './password';
import type {
  ChangePasswordInput,
  ChangePasswordResult,
  IdentityPrincipal,
  IdentityService,
  RoleScope,
} from './types';

const roles = new Set<string>(Object.values(Role));

function isRole(value: string): value is Role {
  return roles.has(value);
}

export class DatabaseIdentityService implements IdentityService {
  constructor(private readonly db: Database) {}

  async login(credentials: LoginRequestDto): Promise<IdentityPrincipal | null> {
    const [account] = await this.db
      .select({
        id: userAccounts.id,
        personId: userAccounts.personId,
        displayName: people.displayName,
        passwordHash: userAccounts.passwordHash,
        mustChangePassword: userAccounts.mustChangePassword,
      })
      .from(userAccounts)
      .innerJoin(people, eq(userAccounts.personId, people.id))
      .where(
        and(
          eq(userAccounts.phone, credentials.phone.trim()),
          eq(people.status, 'active'),
          isNull(people.archivedAt),
        ),
      )
      .limit(1);

    if (!account?.passwordHash) {
      return null;
    }

    if (!(await verifyPassword(account.passwordHash, credentials.password))) {
      return null;
    }

    const today = new Date().toISOString().slice(0, 10);
    const rows = await this.db
      .select({
        role: roleAssignments.role,
        scopeType: roleAssignments.scopeType,
        scopeId: roleAssignments.scopeId,
      })
      .from(roleAssignments)
      .where(
        and(
          eq(roleAssignments.userId, account.id),
          or(isNull(roleAssignments.validFrom), lte(roleAssignments.validFrom, today)),
          or(isNull(roleAssignments.validTo), gte(roleAssignments.validTo, today)),
        ),
      );

    const assignments: RoleScope[] = rows.flatMap((assignment) =>
      isRole(assignment.role) ? [{ ...assignment, role: assignment.role }] : [],
    );
    const userRoles = [...new Set(assignments.map((assignment) => assignment.role))];

    await this.db
      .update(userAccounts)
      .set({ lastLoginAt: new Date() })
      .where(eq(userAccounts.id, account.id));

    return {
      user: {
        id: account.id,
        personId: account.personId,
        displayName: account.displayName,
        roles: userRoles,
      },
      assignments,
      mustChangePassword: account.mustChangePassword,
    };
  }

  async changePassword(input: ChangePasswordInput): Promise<ChangePasswordResult> {
    const [account] = await this.db
      .select({ passwordHash: userAccounts.passwordHash })
      .from(userAccounts)
      .where(eq(userAccounts.id, input.userId))
      .limit(1);

    if (!account) {
      return 'not_found';
    }

    if (
      !account.passwordHash ||
      !(await verifyPassword(account.passwordHash, input.currentPassword))
    ) {
      return 'invalid_credentials';
    }

    const passwordHash = await hashPassword(input.newPassword);

    await this.db
      .update(userAccounts)
      .set({ passwordHash, mustChangePassword: false })
      .where(eq(userAccounts.id, input.userId));

    return 'changed';
  }
}
