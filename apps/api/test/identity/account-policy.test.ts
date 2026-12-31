import { describe, expect, it } from 'vitest';
import { Role, type UUID } from '@pacams/shared';
import {
  canAssignRole,
  canManageAccounts,
  canRevokeRole,
  isPrivilegedRole,
  maskPhone,
  toAccountSummary,
  validateAssignRoleRequest,
} from '../../src/modules/identity/account-policy';

const accountId = '00000000-0000-4000-8000-000000000001' as UUID;
const personId = '00000000-0000-4000-8000-000000000002' as UUID;

const request = (overrides: Record<string, unknown> = {}) =>
  ({
    role: Role.Member,
    ...overrides,
  }) as Parameters<typeof validateAssignRoleRequest>[0];

describe('account policy', () => {
  it('identifies privileged roles and allows only them to manage accounts', () => {
    expect(isPrivilegedRole(Role.SuperAdmin)).toBe(true);
    expect(isPrivilegedRole(Role.Admin)).toBe(true);
    expect(isPrivilegedRole(Role.GroupLeader)).toBe(false);
    expect(isPrivilegedRole(Role.Member)).toBe(false);

    expect(canManageAccounts([Role.SuperAdmin])).toBe(true);
    expect(canManageAccounts([Role.Admin])).toBe(true);
    expect(canManageAccounts([Role.GroupLeader])).toBe(false);
    expect(canManageAccounts([Role.Member])).toBe(false);
    expect(canManageAccounts([])).toBe(false);
  });

  it('allows super admins to assign every role and limits admins to group leaders and members', () => {
    const roles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member];

    for (const targetRole of roles) {
      expect(canAssignRole([Role.SuperAdmin], targetRole)).toBe(true);
    }

    expect(canAssignRole([Role.Admin], Role.GroupLeader)).toBe(true);
    expect(canAssignRole([Role.Admin], Role.Member)).toBe(true);
    expect(canAssignRole([Role.Admin], Role.Admin)).toBe(false);
    expect(canAssignRole([Role.Admin], Role.SuperAdmin)).toBe(false);

    expect(canAssignRole([Role.GroupLeader], Role.GroupLeader)).toBe(false);
    expect(canAssignRole([Role.GroupLeader], Role.Member)).toBe(false);
    expect(canAssignRole([Role.Member], Role.GroupLeader)).toBe(false);
    expect(canAssignRole([Role.Member], Role.Member)).toBe(false);
    expect(canAssignRole([], Role.Member)).toBe(false);
  });

  it('checks role revocation rules and reports the appropriate reason', () => {
    expect(
      canRevokeRole([Role.SuperAdmin], Role.Admin, {
        isSelf: false,
        remainingSuperAdmins: 1,
      }),
    ).toEqual({ allowed: true });

    expect(
      canRevokeRole([Role.Member], Role.Admin, {
        isSelf: false,
        remainingSuperAdmins: 1,
      }),
    ).toEqual({ allowed: false, reason: 'insufficient_role' });

    expect(
      canRevokeRole([Role.SuperAdmin], Role.SuperAdmin, {
        isSelf: true,
        remainingSuperAdmins: 2,
      }),
    ).toEqual({ allowed: false, reason: 'self_super_admin' });

    expect(
      canRevokeRole([Role.SuperAdmin], Role.SuperAdmin, {
        isSelf: false,
        remainingSuperAdmins: 2,
      }),
    ).toEqual({ allowed: true });

    expect(
      canRevokeRole([Role.SuperAdmin], Role.SuperAdmin, {
        isSelf: false,
        remainingSuperAdmins: 1,
      }),
    ).toEqual({ allowed: false, reason: 'last_super_admin' });

    expect(
      canRevokeRole([Role.SuperAdmin], Role.SuperAdmin, {
        isSelf: false,
        remainingSuperAdmins: 0,
      }),
    ).toEqual({ allowed: false, reason: 'last_super_admin' });
  });

  it('masks phone numbers while trimming whitespace', () => {
    expect(maskPhone('+6500000000')).toBe('+65******00');
    expect(maskPhone('12345')).toBe('*****');
    expect(maskPhone('1234')).toBe('****');
    expect(maskPhone('  +6500000000  ')).toBe('+65******00');
  });

  it('builds an account summary with masked phone, deduplicated roles, and ISO date', () => {
    const lastLoginAt = new Date('2024-01-02T03:04:05.000Z');
    const input = {
      id: accountId,
      personId,
      displayName: 'Synthetic Person',
      phone: '+6500000000',
      roles: [Role.Member, Role.Admin, Role.Member],
      mfaEnabled: true,
      mustChangePassword: false,
      lastLoginAt,
      passwordHash: 'synthetic-secret',
      password: 'synthetic-secret',
      totpSecret: 'synthetic-secret',
    } as unknown as Parameters<typeof toAccountSummary>[0];

    const summary = toAccountSummary(input);

    expect(summary).toEqual({
      id: accountId,
      personId,
      displayName: 'Synthetic Person',
      phoneMasked: '+65******00',
      roles: [Role.Member, Role.Admin],
      mfaEnabled: true,
      mustChangePassword: false,
      lastLoginAt: '2024-01-02T03:04:05.000Z',
    });

    const keys = Object.keys(summary);
    for (const secretKey of ['passwordHash', 'password', 'totpSecret', 'phone']) {
      expect(keys).not.toContain(secretKey);
    }
  });

  it('validates a member assignment request', () => {
    expect(validateAssignRoleRequest(request())).toEqual([]);
    expect(validateAssignRoleRequest(request({ validFrom: '2024-02-29' }))).toEqual([]);
  });

  it('requires scope type and scope id to be supplied together', () => {
    expect(validateAssignRoleRequest(request({ scopeType: 'group' }))).toContain(
      'scope_pair_required',
    );
    expect(validateAssignRoleRequest(request({ scopeId: accountId }))).toContain(
      'scope_pair_required',
    );
  });

  it('requires a scope for group leaders', () => {
    expect(
      validateAssignRoleRequest(request({ role: Role.GroupLeader })),
    ).toContain('scope_required_for_group_leader');
  });

  it('rejects invalid dates and inverted validity windows', () => {
    expect(
      validateAssignRoleRequest(request({ validFrom: 'not-a-date' })),
    ).toContain('invalid_valid_from');
    expect(
      validateAssignRoleRequest(request({ validTo: 'not-a-date' })),
    ).toContain('invalid_valid_to');
    expect(
      validateAssignRoleRequest(request({ validFrom: '2025-02-30' })),
    ).toContain('invalid_valid_from');
    expect(
      validateAssignRoleRequest(request({ validTo: '2025-13-01' })),
    ).toContain('invalid_valid_to');
    expect(
      validateAssignRoleRequest(
        request({
          validFrom: '2025-01-02',
          validTo: '2025-01-01',
        }),
      ),
    ).toContain('valid_range_inverted');
  });

  it('accepts a scoped group leader assignment with a valid window', () => {
    expect(
      validateAssignRoleRequest(
        request({
          role: Role.GroupLeader,
          scopeType: 'group',
          scopeId: accountId,
          validFrom: '2025-01-01',
          validTo: '2025-12-31',
        }),
      ),
    ).toEqual([]);
  });
});
