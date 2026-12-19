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
  // No refresh tokens are issued anymore: the session ends when the access
  // token expires (web client logs out on 401). 'refresh' remains in the
  // union only so legacy/forged refresh tokens type-check at verification
  // sites; guards reject any token whose tokenType is not 'access'.
  tokenType: 'access' | 'refresh' | 'mfa';
}

export interface AccessTokenPayload extends TokenBase {
  tokenType: 'access';
  personId: UUID;
  roles: Role[];
  assignments: RoleScope[];
  mustChangePassword: boolean;
}

/** Legacy only: refresh tokens are no longer issued and are always rejected. */
export interface RefreshTokenPayload extends TokenBase {
  tokenType: 'refresh';
}

export interface MfaTokenPayload extends TokenBase {
  tokenType: 'mfa';
}

export type AuthTokenPayload = AccessTokenPayload | RefreshTokenPayload | MfaTokenPayload;

/**
 * Auth audit events that carry a known account id. Failed logins for an
 * unknown/wrong credential pair are intentionally not recorded here:
 * audit_events.actor_user_id is a non-null FK and the identity service
 * does not reveal whether the account exists (no enumeration).
 */
export interface AuthAuditEvent {
  actorUserId: UUID;
  action:
    | 'auth.login.success'
    | 'auth.mfa.success'
    | 'auth.mfa.failure'
    | 'auth.change_password.success'
    | 'auth.change_password.failure';
  ip: string;
}

export type AuthAuditRecorder = (event: AuthAuditEvent) => Promise<void>;
