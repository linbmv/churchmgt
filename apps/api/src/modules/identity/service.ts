import { Role, type LoginRequestDto, type UUID } from '@pacams/shared';
import { and, eq, isNull, lte, gte, or } from 'drizzle-orm';

import type { Database } from '../../db/client';
import { people, roleAssignments, userAccounts } from '../../db/schema';
import { hashPassword, verifyPassword } from './password';
import { generateTotpSecret, verifyTotpCode } from './totp';
import type {
  ChangePasswordInput,
  ChangePasswordResult,
  IdentityPrincipal,
  IdentityService,
  MfaDisableResult,
  MfaSetupBeginResult,
  MfaSetupConfirmResult,
  MfaVerifyResult,
  RoleScope,
} from './types';

const roles = new Set<string>(Object.values(Role));

function isRole(value: string): value is Role {
  return roles.has(value);
}

interface AccountRow {
  id: UUID;
  personId: UUID;
  displayName: string;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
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
        mfaEnabled: userAccounts.mfaEnabled,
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

    const principal = await this.buildPrincipal(account);

    await this.db
      .update(userAccounts)
      .set({ lastLoginAt: new Date() })
      .where(eq(userAccounts.id, account.id));

    return principal;
  }

  async getPrincipalById(userId: UUID): Promise<IdentityPrincipal | null> {
    const [account] = await this.db
      .select({
        id: userAccounts.id,
        personId: userAccounts.personId,
        displayName: people.displayName,
        mustChangePassword: userAccounts.mustChangePassword,
        mfaEnabled: userAccounts.mfaEnabled,
      })
      .from(userAccounts)
      .innerJoin(people, eq(userAccounts.personId, people.id))
      .where(
        and(eq(userAccounts.id, userId), eq(people.status, 'active'), isNull(people.archivedAt)),
      )
      .limit(1);

    if (!account) {
      return null;
    }

    return this.buildPrincipal(account);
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

  async beginMfaSetup(userId: UUID): Promise<MfaSetupBeginResult> {
    const [account] = await this.db
      .select({
        phone: userAccounts.phone,
        mfaEnabled: userAccounts.mfaEnabled,
      })
      .from(userAccounts)
      .where(eq(userAccounts.id, userId))
      .limit(1);

    if (!account) {
      return 'not_found';
    }

    if (account.mfaEnabled) {
      return 'already_enabled';
    }

    const secret = generateTotpSecret();

    await this.db
      .update(userAccounts)
      .set({ totpSecret: secret })
      .where(eq(userAccounts.id, userId));

    return { secret, accountLabel: account.phone };
  }

  async confirmMfaSetup(userId: UUID, code: string): Promise<MfaSetupConfirmResult> {
    const [account] = await this.db
      .select({
        totpSecret: userAccounts.totpSecret,
        mfaEnabled: userAccounts.mfaEnabled,
      })
      .from(userAccounts)
      .where(eq(userAccounts.id, userId))
      .limit(1);

    if (!account) {
      return 'not_found';
    }

    if (account.mfaEnabled || !account.totpSecret) {
      return 'not_pending';
    }

    if (!verifyTotpCode(account.totpSecret, code)) {
      return 'invalid_code';
    }

    await this.db
      .update(userAccounts)
      .set({ mfaEnabled: true, mfaEnforcedAt: new Date() })
      .where(eq(userAccounts.id, userId));

    return 'enabled';
  }

  async verifyMfaLogin(userId: UUID, code: string): Promise<MfaVerifyResult> {
    const [account] = await this.db
      .select({
        totpSecret: userAccounts.totpSecret,
        mfaEnabled: userAccounts.mfaEnabled,
      })
      .from(userAccounts)
      .where(eq(userAccounts.id, userId))
      .limit(1);

    if (!account) {
      return 'not_found';
    }

    if (!account.mfaEnabled || !account.totpSecret) {
      return 'not_enabled';
    }

    return verifyTotpCode(account.totpSecret, code) ? 'verified' : 'invalid_code';
  }

  async disableMfa(userId: UUID, code: string): Promise<MfaDisableResult> {
    const verification = await this.verifyMfaLogin(userId, code);

    if (verification !== 'verified') {
      return verification === 'invalid_code' ? 'invalid_code' : verification;
    }

    await this.db
      .update(userAccounts)
      .set({ mfaEnabled: false, totpSecret: null, mfaEnforcedAt: null })
      .where(eq(userAccounts.id, userId));

    return 'disabled';
  }

  private async buildPrincipal(account: AccountRow): Promise<IdentityPrincipal> {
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

    return {
      user: {
        id: account.id,
        personId: account.personId,
        displayName: account.displayName,
        roles: userRoles,
      },
      assignments,
      mustChangePassword: account.mustChangePassword,
      mfaEnabled: account.mfaEnabled,
    };
  }
}
