import type { AuthUserDto, LoginRequestDto, Role, UUID } from '@pacams/shared';

export interface RoleScope {
  role: Role;
  scopeType: string | null;
  scopeId: UUID | null;
}

export interface IdentityPrincipal {
  user: AuthUserDto;
  assignments: RoleScope[];
  mustChangePassword: boolean;
}

export interface ChangePasswordInput {
  userId: UUID;
  currentPassword: string;
  newPassword: string;
}

export type ChangePasswordResult = 'changed' | 'invalid_credentials' | 'not_found';

export interface IdentityService {
  login(credentials: LoginRequestDto): Promise<IdentityPrincipal | null>;
  changePassword(input: ChangePasswordInput): Promise<ChangePasswordResult>;
}

interface TokenBase {
  sub: UUID;
  tokenType: 'access' | 'refresh';
}

export interface AccessTokenPayload extends TokenBase {
  tokenType: 'access';
  personId: UUID;
  roles: Role[];
  assignments: RoleScope[];
  mustChangePassword: boolean;
}

export interface RefreshTokenPayload extends TokenBase {
  tokenType: 'refresh';
}

export type AuthTokenPayload = AccessTokenPayload | RefreshTokenPayload;
