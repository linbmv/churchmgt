import type { AuthUserDto, LoginResponseDto } from '@pacams/shared';
import { defineStore } from 'pinia';

type MfaAwareAuthUserDto = AuthUserDto & {
  mfaEnabled?: boolean;
};

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  user: MfaAwareAuthUserDto | null;
  mustChangePassword: boolean;
  mfaEnabled: boolean | null;
  mfaSetupRequired: boolean;
  mfaChallengeToken: string | null;
  mfaChallengePhone: string | null;
}

export interface LoginSession extends Omit<LoginResponseDto, 'user'> {
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  user: MfaAwareAuthUserDto;
}

const privilegedRoles = new Set(['admin', 'super_admin']);

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    user: null,
    mustChangePassword: false,
    mfaEnabled: null,
    mfaSetupRequired: false,
    mfaChallengeToken: null,
    mfaChallengePhone: null,
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.accessToken && state.user),
    hasPendingMfaChallenge: (state) => Boolean(state.mfaChallengeToken),
    hasPrivilegedRole: (state) =>
      Boolean(state.user?.roles.some((role) => privilegedRoles.has(role))),
    requiresMfaSetup: (state) =>
      Boolean(state.accessToken && state.user && state.mfaSetupRequired),
  },
  actions: {
    setSession(session: LoginSession) {
      this.accessToken = session.accessToken;
      this.refreshToken = session.refreshToken;
      this.expiresAt = Date.now() + session.expiresIn * 1000;
      this.user = session.user;
      this.mustChangePassword = session.mustChangePassword ?? false;
      this.mfaEnabled = session.user.mfaEnabled ?? session.mfaEnabled ?? null;
      const isPrivileged = session.user.roles.some((role) => privilegedRoles.has(role));
      this.mfaSetupRequired =
        session.mfaSetupRequired ?? (isPrivileged && this.mfaEnabled === false);
      this.clearMfaChallenge();
    },
    updateTokens(accessToken: string, refreshToken: string, expiresIn: number) {
      this.accessToken = accessToken;
      this.refreshToken = refreshToken;
      this.expiresAt = Date.now() + expiresIn * 1000;
    },
    completePasswordChange() {
      this.mustChangePassword = false;
    },
    beginMfaChallenge(mfaToken: string, phone: string) {
      this.mfaChallengeToken = mfaToken;
      this.mfaChallengePhone = phone;
    },
    clearMfaChallenge() {
      this.mfaChallengeToken = null;
      this.mfaChallengePhone = null;
    },
    completeMfaSetup() {
      this.mfaEnabled = true;
      this.mfaSetupRequired = false;
      if (this.user) {
        this.user.mfaEnabled = true;
      }
    },
    completeMfaDisable() {
      this.mfaEnabled = false;
      if (this.user) {
        this.user.mfaEnabled = false;
      }
      this.mfaSetupRequired = this.hasPrivilegedRole;
    },
    clearSession() {
      this.$reset();
    },
  },
  persist: {
    key: 'pacams-auth',
    pick: [
      'accessToken',
      'refreshToken',
      'expiresAt',
      'user',
      'mustChangePassword',
      'mfaEnabled',
      'mfaSetupRequired',
    ],
  },
});
