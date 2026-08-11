import { apiClient } from '@/api/client';

import type {
  MfaCodeRequestDto,
  MfaLoginSessionDto,
  MfaLoginVerificationRequestDto,
  MfaSetupResponseDto,
} from './types';

export function normalizeMfaCode(value: string): string {
  return value.replace(/\D/gu, '').slice(0, 6);
}

export function isCompleteMfaCode(value: string): boolean {
  return /^\d{6}$/u.test(value);
}

export function useMfaApi() {
  function beginSetup(): Promise<MfaSetupResponseDto> {
    return apiClient.post<MfaSetupResponseDto>('/auth/mfa/setup');
  }

  function verifySetup(code: string): Promise<void> {
    const payload: MfaCodeRequestDto = { code: normalizeMfaCode(code) };
    return apiClient.post<void>('/auth/mfa/verify', payload);
  }

  function verifyLogin(mfaToken: string, code: string): Promise<MfaLoginSessionDto> {
    const payload: MfaLoginVerificationRequestDto = {
      code: normalizeMfaCode(code),
      mfaToken,
    };
    return apiClient.post<MfaLoginSessionDto>('/auth/mfa/verify', payload, {
      auth: false,
    });
  }

  function disable(code: string): Promise<void> {
    const payload: MfaCodeRequestDto = { code: normalizeMfaCode(code) };
    return apiClient.post<void>('/auth/mfa/disable', payload);
  }

  return {
    beginSetup,
    disable,
    verifyLogin,
    verifySetup,
  };
}
