import { computed, ref } from 'vue';

import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

import type { MfaSetupResponseDto } from './types';
import { isCompleteMfaCode, useMfaApi } from './useMfaApi';

function isValidSetupResponse(value: unknown): value is MfaSetupResponseDto {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Partial<MfaSetupResponseDto>;
  return Boolean(candidate.secret?.trim() && candidate.otpauthUrl?.startsWith('otpauth://'));
}

export function useMfaEnrollment() {
  const authStore = useAuthStore();
  const mfaApi = useMfaApi();
  const setup = ref<MfaSetupResponseDto | null>(null);
  const isStarting = ref(false);
  const isVerifying = ref(false);
  const isDisabling = ref(false);

  const isEnabled = computed(() => authStore.mfaEnabled === true);
  const mustKeepEnabled = computed(() => authStore.hasPrivilegedRole);

  async function startSetup(): Promise<boolean> {
    if (isStarting.value) return false;

    isStarting.value = true;
    try {
      const response = await mfaApi.beginSetup();
      if (!isValidSetupResponse(response)) {
        notifyError('服务未返回有效的验证器绑定信息，请稍后重试');
        return false;
      }

      setup.value = response;
      return true;
    } catch {
      return false;
    } finally {
      isStarting.value = false;
    }
  }

  async function confirmSetup(code: string): Promise<boolean> {
    if (isVerifying.value) return false;
    if (!setup.value) {
      notifyError('绑定信息已失效，请重新获取二维码');
      return false;
    }
    if (!isCompleteMfaCode(code)) {
      notifyError('请输入验证器显示的 6 位验证码');
      return false;
    }

    isVerifying.value = true;
    try {
      await mfaApi.verifySetup(code);
      authStore.completeMfaSetup();
      setup.value = null;
      notifySuccess('双重验证已启用');
      return true;
    } catch {
      return false;
    } finally {
      isVerifying.value = false;
    }
  }

  async function disableMfa(code: string): Promise<boolean> {
    if (isDisabling.value) return false;
    if (!isEnabled.value) {
      notifyError('当前账号尚未启用双重验证');
      return false;
    }
    if (mustKeepEnabled.value) {
      notifyError('管理员账号必须保持双重验证，不能解绑');
      return false;
    }
    if (!isCompleteMfaCode(code)) {
      notifyError('请输入验证器显示的 6 位验证码');
      return false;
    }

    isDisabling.value = true;
    try {
      await mfaApi.disable(code);
      authStore.completeMfaDisable();
      notifySuccess('双重验证已解绑');
      return true;
    } catch {
      return false;
    } finally {
      isDisabling.value = false;
    }
  }

  function cancelSetup(): void {
    setup.value = null;
  }

  return {
    authStore,
    cancelSetup,
    confirmSetup,
    disableMfa,
    isDisabling,
    isEnabled,
    isStarting,
    isVerifying,
    mustKeepEnabled,
    setup,
    startSetup,
  };
}
