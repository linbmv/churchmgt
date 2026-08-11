<script setup lang="ts">
import {
  Button as VanButton,
  CellGroup as VanCellGroup,
  Field as VanField,
  Icon as VanIcon,
  NavBar as VanNavBar,
  NoticeBar as VanNoticeBar,
} from 'vant';
import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { normalizeMfaCode, useMfaLoginChallenge } from '@/composables/mfa';

const router = useRouter();
const code = ref('');
const { authStore, cancel, challengePhone, challengeToken, isVerifying, verify } =
  useMfaLoginChallenge();

function updateCode(value: string): void {
  code.value = normalizeMfaCode(value);
}

function returnToLogin(): void {
  cancel();
  void router.replace({ name: 'mobile-login' });
}

async function handleSubmit(): Promise<void> {
  const session = await verify(code.value);
  if (!session) return;

  const nextRoute = authStore.mustChangePassword
    ? 'mobile-change-password'
    : authStore.requiresMfaSetup
      ? 'mobile-mfa-setup'
      : 'mobile-home';
  await router.replace({ name: nextRoute });
}
</script>

<template>
  <main class="mobile-mfa-challenge">
    <van-nav-bar title="登录验证" left-arrow safe-area-inset-top @click-left="returnToLogin" />

    <section class="mobile-mfa-challenge__content" aria-labelledby="mobile-mfa-challenge-title">
      <van-icon name="shield-o" class="mobile-mfa-challenge__icon" />
      <h1 id="mobile-mfa-challenge-title">输入双重验证码</h1>
      <p v-if="challengePhone">账号 {{ challengePhone }}</p>
      <p v-else>打开验证器应用，输入当前显示的 6 位验证码。</p>

      <van-notice-bar v-if="!challengeToken" wrapable left-icon="warning-o">
        本次登录验证已失效，请返回登录页重新登录。
      </van-notice-bar>

      <template v-else>
        <van-cell-group inset class="mobile-mfa-challenge__fields">
          <van-field
            :model-value="code"
            name="code"
            type="tel"
            inputmode="numeric"
            autocomplete="one-time-code"
            autofocus
            placeholder="000000"
            maxlength="6"
            @update:model-value="updateCode"
          />
        </van-cell-group>
        <van-button
          class="mobile-mfa-challenge__submit"
          block
          type="primary"
          :disabled="code.length !== 6"
          :loading="isVerifying"
          loading-text="正在验证"
          @click="handleSubmit"
        >
          验证并登录
        </van-button>
      </template>

      <button class="mobile-mfa-challenge__back" type="button" @click="returnToLogin">
        返回登录
      </button>
    </section>
  </main>
</template>

<style scoped>
.mobile-mfa-challenge {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
}

.mobile-mfa-challenge :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-mfa-challenge :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-mfa-challenge__content {
  width: min(100%, 520px);
  margin: 0 auto;
  padding: 40px 0 32px;
  text-align: center;
}

.mobile-mfa-challenge__icon {
  color: var(--color-brand);
  font-size: 52px;
}

.mobile-mfa-challenge__content h1,
.mobile-mfa-challenge__content > p {
  margin-right: 20px;
  margin-left: 20px;
}

.mobile-mfa-challenge__content h1 {
  margin-top: 14px;
  margin-bottom: 7px;
  font-size: 28px;
  line-height: 1.4;
}

.mobile-mfa-challenge__content > p {
  margin-top: 0;
  margin-bottom: 26px;
  color: var(--color-text-secondary);
}

.mobile-mfa-challenge__fields {
  margin: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.mobile-mfa-challenge__fields :deep(.van-field__control) {
  min-height: 54px;
  font-size: 34px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  text-align: center;
}

.mobile-mfa-challenge__submit {
  width: calc(100% - 40px);
  min-height: 52px;
  margin: 24px 20px 0;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}

.mobile-mfa-challenge__back {
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  margin-top: 14px;
  border: 0;
  background: transparent;
  color: var(--color-brand);
}
</style>
