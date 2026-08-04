import type { Role } from '../constants';
import type { ISODate, ISODateTime, UUID } from './common';

export interface UserAccount {
  id: UUID;
  personId: UUID;
  phone: string;
  passwordHash: string | null;
  mfaEnabled: boolean;
  lastLoginAt: ISODateTime | null;
}

export interface RoleAssignment {
  id: UUID;
  userId: UUID;
  role: Role;
  scopeType: string | null;
  scopeId: UUID | null;
  validFrom: ISODate | null;
  validTo: ISODate | null;
}
