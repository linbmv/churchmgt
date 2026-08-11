import type { AuthUserDto, LoginResponseDto } from '@pacams/shared';

import type { LoginSession } from '@/stores/auth';

export type MfaAuthUserDto = AuthUserDto & {
  mfaEnabled?: boolean;
};

export interface MfaLoginSessionDto extends Omit<LoginResponseDto, 'user'> {
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  user: MfaAuthUserDto;
}

export interface MfaChallengeResponseDto {
  mfaRequired: true;
  mfaToken: string;
}

export type LoginAttemptResponseDto = MfaLoginSessionDto | MfaChallengeResponseDto;

export interface MfaSetupResponseDto {
  secret: string;
  otpauthUrl: string;
}

export interface MfaCodeRequestDto {
  code: string;
}

export interface MfaLoginVerificationRequestDto extends MfaCodeRequestDto {
  mfaToken: string;
}

export function isMfaChallengeResponse(response: unknown): response is MfaChallengeResponseDto {
  if (!response || typeof response !== 'object') return false;

  const candidate = response as Partial<MfaChallengeResponseDto>;
  return candidate.mfaRequired === true && Boolean(candidate.mfaToken?.trim());
}

export function isLoginSession(value: unknown): value is LoginSession {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Partial<LoginSession>;
  return (
    Boolean(candidate.accessToken?.trim()) &&
    Boolean(candidate.refreshToken?.trim()) &&
    typeof candidate.expiresIn === 'number' &&
    Number.isFinite(candidate.expiresIn) &&
    candidate.expiresIn > 0 &&
    Boolean(candidate.user?.id?.trim()) &&
    Boolean(candidate.user?.personId?.trim()) &&
    typeof candidate.user?.displayName === 'string' &&
    Array.isArray(candidate.user.roles)
  );
}
