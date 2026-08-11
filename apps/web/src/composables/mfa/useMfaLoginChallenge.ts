import { computed, ref } from 'vue';

import { useAuthStore, type LoginSession } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

import { isLoginSession } from './types';
import { isCompleteMfaCode, useMfaApi } from './useMfaApi';

export function useMfaLoginChallenge() {
  const authStore = useAuthStore();
  const mfaApi = useMfaApi();
  const isVerifying = ref(false);

  const challengeToken = computed(() => authStore.mfaChallengeToken);
  const challengePhone = computed(() => authStore.mfaChallengePhone);

  async function verify(code: string): Promise<LoginSession | null> {
    if (isVerifying.value) return null;
    if (!challengeToken.value) {
      notifyError('登录验证已失效，请重新输入手机号和密码');
      return null;
    }
    if (!isCompleteMfaCode(code)) {
      notifyError('请输入验证器显示的 6 位验证码');
      return null;
    }

    isVerifying.value = true;
    try {
      const response = await mfaApi.verifyLogin(challengeToken.value, code);
      if (!isLoginSession(response)) {
        notifyError('服务未返回有效的登录会话，请重新登录');
        return null;
      }

      authStore.setSession(response);
      notifySuccess('身份验证成功');
      return response;
    } catch {
      return null;
    } finally {
      isVerifying.value = false;
    }
  }

  function cancel(): void {
    authStore.clearMfaChallenge();
  }

  return {
    authStore,
    cancel,
    challengePhone,
    challengeToken,
    isVerifying,
    verify,
  };
}
