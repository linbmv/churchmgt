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
  mfaEnabled: boolean;
}

export interface ChangePasswordInput {
  userId: UUID;
  currentPassword: string;
  newPassword: string;
}

export type ChangePasswordResult = 'changed' | 'invalid_credentials' | 'not_found';

export interface MfaSetupState {
  secret: string;
  accountLabel: string;
}

export type MfaSetupBeginResult = MfaSetupState | 'already_enabled' | 'not_found';

export type MfaSetupConfirmResult = 'enabled' | 'invalid_code' | 'not_pending' | 'not_found';

export type MfaVerifyResult = 'verified' | 'invalid_code' | 'not_enabled' | 'not_found';

export type MfaDisableResult = 'disabled' | 'invalid_code' | 'not_enabled' | 'not_found';

export interface IdentityService {
  login(credentials: LoginRequestDto): Promise<IdentityPrincipal | null>;
  changePassword(input: ChangePasswordInput): Promise<ChangePasswordResult>;
  getPrincipalById(userId: UUID): Promise<IdentityPrincipal | null>;
  beginMfaSetup(userId: UUID): Promise<MfaSetupBeginResult>;
  confirmMfaSetup(userId: UUID, code: string): Promise<MfaSetupConfirmResult>;
  verifyMfaLogin(userId: UUID, code: string): Promise<MfaVerifyResult>;
  disableMfa(userId: UUID, code: string): Promise<MfaDisableResult>;
}

interface TokenBase {
  sub: UUID;
  tokenType: 'access' | 'refresh' | 'mfa';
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

export interface MfaTokenPayload extends TokenBase {
  tokenType: 'mfa';
}

export type AuthTokenPayload = AccessTokenPayload | RefreshTokenPayload | MfaTokenPayload;
