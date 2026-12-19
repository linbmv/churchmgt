import type { LoginRequestDto } from '@pacams/shared';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { apiClient } from '@/api/client';
import {
  isLoginSession,
  isMfaChallengeResponse,
  type LoginAttemptResponseDto,
} from '@/composables/mfa';
import { getDeviceKind, getDeviceRouteName } from '@/router/device';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

interface ChangePasswordRequestDto {
  currentPassword: string;
  newPassword: string;
}

function getActiveDevice(routePath: string): 'mobile' | 'desktop' {
  if (routePath.startsWith('/m/')) return 'mobile';
  if (routePath.startsWith('/pc/')) return 'desktop';
  return getDeviceKind();
}

function nextAuthenticatedPage(authStore: ReturnType<typeof useAuthStore>) {
  if (authStore.mustChangePassword) return 'change-password' as const;
  if (authStore.requiresMfaSetup) return 'mfa-setup' as const;
  return 'home' as const;
}

export function useAuth() {
  const route = useRoute();
  const router = useRouter();
  const authStore = useAuthStore();
  const isSubmitting = ref(false);

  async function login(credentials: LoginRequestDto): Promise<void> {
    isSubmitting.value = true;
    try {
      const response = await apiClient.post<LoginAttemptResponseDto>('/auth/login', credentials, {
        auth: false,
      });

      if (isMfaChallengeResponse(response)) {
        authStore.beginMfaChallenge(response.mfaToken, credentials.phone.trim());
        await router.replace({
          name: getDeviceRouteName(getActiveDevice(route.path), 'mfa-challenge'),
        });
        return;
      }

      if (!isLoginSession(response)) {
        notifyError('登录服务返回的数据不完整，请稍后重试');
        return;
      }

      authStore.setSession(response);

      const page = nextAuthenticatedPage(authStore);
      await router.replace({ name: getDeviceRouteName(getActiveDevice(route.path), page) });
    } catch {
      return;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
    if (isSubmitting.value) return;
    isSubmitting.value = true;
    try {
      const payload: ChangePasswordRequestDto = { currentPassword, newPassword };
      await apiClient.post<void>('/auth/change-password', payload);
      authStore.clearSession();
      notifySuccess('密码修改成功，请重新登录');
      await router.replace({
        name: getDeviceRouteName(getActiveDevice(route.path), 'login'),
      });
    } catch {
      return;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function logout(): Promise<void> {
    authStore.clearSession();
    await router.replace({ name: getDeviceRouteName(getActiveDevice(route.path), 'login') });
  }

  return {
    authStore,
    changePassword,
    isSubmitting,
    login,
    logout,
  };
}
