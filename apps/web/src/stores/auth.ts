import type { AuthUserDto, LoginResponseDto } from '@pacams/shared';
import { defineStore } from 'pinia';

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  user: AuthUserDto | null;
  mustChangePassword: boolean;
}

export interface LoginSession extends LoginResponseDto {
  mustChangePassword?: boolean;
}

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    user: null,
    mustChangePassword: false,
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.accessToken && state.user),
  },
  actions: {
    setSession(session: LoginSession) {
      this.accessToken = session.accessToken;
      this.refreshToken = session.refreshToken;
      this.expiresAt = Date.now() + session.expiresIn * 1000;
      this.user = session.user;
      this.mustChangePassword = session.mustChangePassword ?? false;
    },
    updateTokens(accessToken: string, refreshToken: string, expiresIn: number) {
      this.accessToken = accessToken;
      this.refreshToken = refreshToken;
      this.expiresAt = Date.now() + expiresIn * 1000;
    },
    completePasswordChange() {
      this.mustChangePassword = false;
    },
    clearSession() {
      this.$reset();
    },
  },
  persist: {
    key: 'pacams-auth',
    pick: ['accessToken', 'refreshToken', 'expiresAt', 'user', 'mustChangePassword'],
  },
});
