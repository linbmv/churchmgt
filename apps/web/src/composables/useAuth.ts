import type { LoginRequestDto } from '@pacams/shared';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { apiClient } from '@/api/client';
import type { AuthLoginResponseDto } from '@/api/client';
import { getDeviceKind, getDeviceRouteName } from '@/router/device';
import { useAuthStore } from '@/stores/auth';
import { notifySuccess } from '@/utils/feedback';

interface ChangePasswordRequestDto {
  newPassword: string;
}

function getActiveDevice(routePath: string): 'mobile' | 'desktop' {
  if (routePath.startsWith('/m/')) return 'mobile';
  if (routePath.startsWith('/pc/')) return 'desktop';
  return getDeviceKind();
}

export function useAuth() {
  const route = useRoute();
  const router = useRouter();
  const authStore = useAuthStore();
  const isSubmitting = ref(false);

  async function login(credentials: LoginRequestDto): Promise<void> {
    isSubmitting.value = true;
    try {
      const session = await apiClient.post<AuthLoginResponseDto>('/auth/login', credentials, {
        auth: false,
      });
      authStore.setSession(session);

      const page = authStore.mustChangePassword ? 'change-password' : 'home';
      await router.replace({ name: getDeviceRouteName(getActiveDevice(route.path), page) });
    } catch {
      return;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function changePassword(newPassword: string): Promise<void> {
    isSubmitting.value = true;
    try {
      const payload: ChangePasswordRequestDto = { newPassword };
      await apiClient.post<void>('/auth/change-password', payload);
      authStore.completePasswordChange();
      notifySuccess('密码设置成功');
      await router.replace({ name: getDeviceRouteName(getActiveDevice(route.path), 'home') });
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
