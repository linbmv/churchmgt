import {
  Role,
  type AccountSummaryDto,
  type AssignRoleRequestDto,
  type Role as RoleType,
} from '@pacams/shared';
import type { UUID } from '@pacams/shared';

export const PRIVILEGED_ROLES: ReadonlySet<RoleType> = new Set<RoleType>([
  Role.SuperAdmin,
  Role.Admin,
]);

export function isPrivilegedRole(role: RoleType): boolean {
  return PRIVILEGED_ROLES.has(role);
}

export function canManageAccounts(actorRoles: readonly RoleType[]): boolean {
  return actorRoles.some(isPrivilegedRole);
}

export function canAssignRole(
  actorRoles: readonly RoleType[],
  targetRole: RoleType,
): boolean {
  if (actorRoles.includes(Role.SuperAdmin)) {
    return true;
  }

  return actorRoles.includes(Role.Admin)
    && (targetRole === Role.GroupLeader || targetRole === Role.Member);
}

export function canRevokeRole(
  actorRoles: readonly RoleType[],
  targetRole: RoleType,
  /** Number of super_admin assignments before this revocation, including the target assignment. */
  opts: { isSelf: boolean; remainingSuperAdmins: number },
): { allowed: boolean; reason?: 'insufficient_role' | 'self_super_admin' | 'last_super_admin' } {
  if (!canAssignRole(actorRoles, targetRole)) {
    return { allowed: false, reason: 'insufficient_role' };
  }

  if (targetRole === Role.SuperAdmin && opts.isSelf) {
    return { allowed: false, reason: 'self_super_admin' };
  }

  if (targetRole === Role.SuperAdmin && opts.remainingSuperAdmins <= 1) {
    return { allowed: false, reason: 'last_super_admin' };
  }

  return { allowed: true };
}

export function maskPhone(phone: string): string {
  const trimmedPhone = phone.trim();
  if (trimmedPhone.length <= 5) {
    return '*'.repeat(trimmedPhone.length);
  }

  return `${trimmedPhone.slice(0, 3)}${'*'.repeat(trimmedPhone.length - 5)}${trimmedPhone.slice(-2)}`;
}

export function toAccountSummary(input: {
  id: string;
  personId: string;
  displayName: string;
  phone: string;
  roles: RoleType[];
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | string | null;
}): AccountSummaryDto {
  // Callers must not pass password_hash or totp_secret.
  return {
    id: input.id as UUID,
    personId: input.personId as UUID,
    displayName: input.displayName,
    phoneMasked: maskPhone(input.phone),
    roles: [...new Set(input.roles)],
    mfaEnabled: input.mfaEnabled,
    mustChangePassword: input.mustChangePassword,
    lastLoginAt: input.lastLoginAt instanceof Date
      ? input.lastLoginAt.toISOString()
      : input.lastLoginAt,
  };
}

function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    return false;
  }

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDay = daysInMonth[month - 1] ?? 0;
  return day >= 1 && day <= maxDay;
}

export function validateAssignRoleRequest(req: AssignRoleRequestDto): string[] {
  const errors: string[] = [];
  const hasScopeType = req.scopeType != null;
  const hasScopeId = req.scopeId != null;

  if (hasScopeType !== hasScopeId) {
    errors.push('scope_pair_required');
  }

  if (req.role === Role.GroupLeader && (!hasScopeType || !hasScopeId)) {
    errors.push('scope_required_for_group_leader');
  }

  const validFrom = req.validFrom ?? null;
  const validTo = req.validTo ?? null;
  const validFromWellFormed = validFrom === null || isValidDateString(validFrom);
  const validToWellFormed = validTo === null || isValidDateString(validTo);

  if (validFrom !== null && !validFromWellFormed) {
    errors.push('invalid_valid_from');
  }

  if (validTo !== null && !validToWellFormed) {
    errors.push('invalid_valid_to');
  }

  if (
    validFrom !== null
    && validTo !== null
    && validFromWellFormed
    && validToWellFormed
    && validTo < validFrom
  ) {
    errors.push('valid_range_inverted');
  }

  return errors;
}
