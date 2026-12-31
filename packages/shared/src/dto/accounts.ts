import type { Role } from '../constants';
import type { UUID } from '../types';

/** Account summary data; secrets are never included, and the phone number is masked. */
export interface AccountSummaryDto {
  id: UUID;
  personId: UUID;
  displayName: string;
  phoneMasked: string;
  roles: Role[];
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}

export interface RoleAssignmentDto {
  id: UUID;
  userId: UUID;
  role: Role;
  scopeType: string | null;
  scopeId: UUID | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface AssignRoleRequestDto {
  role: Role;
  scopeType?: string | null;
  scopeId?: UUID | null;
  validFrom?: string | null;
  validTo?: string | null;
}

export interface AccountListQueryDto {
  role?: Role;
  mfaEnabled?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}
