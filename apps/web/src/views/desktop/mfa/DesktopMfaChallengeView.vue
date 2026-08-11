<script setup lang="ts">
import { ArrowLeftOutlined, SafetyCertificateOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
} from 'ant-design-vue';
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
  void router.replace({ name: 'desktop-login' });
}

async function handleSubmit(): Promise<void> {
  const session = await verify(code.value);
  if (!session) return;

  const nextRoute = authStore.mustChangePassword
    ? 'desktop-change-password'
    : authStore.requiresMfaSetup
      ? 'desktop-mfa-setup'
      : 'desktop-home';
  await router.replace({ name: nextRoute });
}
</script>

<template>
  <main class="desktop-mfa-challenge">
    <header class="desktop-mfa-challenge__brand">
      <img src="/favicon.svg" alt="" width="48" height="48" />
      <span>泛亚聚会管理</span>
    </header>

    <section class="desktop-mfa-challenge__panel" aria-labelledby="desktop-mfa-challenge-title">
      <safety-certificate-outlined class="desktop-mfa-challenge__icon" />
      <h1 id="desktop-mfa-challenge-title">输入双重验证码</h1>
      <p v-if="challengePhone">账号 {{ challengePhone }}</p>
      <p v-else>打开验证器应用，输入当前显示的 6 位验证码。</p>

      <a-alert
        v-if="!challengeToken"
        type="warning"
        show-icon
        message="本次登录验证已失效"
        description="请返回登录页重新输入手机号和密码。"
      />

      <a-form v-else layout="vertical" @finish="handleSubmit">
        <a-form-item label="6 位验证码">
          <a-input
            :value="code"
            class="desktop-mfa-challenge__input"
            inputmode="numeric"
            autocomplete="one-time-code"
            autofocus
            placeholder="000000"
            :maxlength="6"
            @update:value="updateCode"
          />
        </a-form-item>
        <a-button
          type="primary"
          size="large"
          block
          html-type="submit"
          :disabled="code.length !== 6"
          :loading="isVerifying"
        >
          验证并登录
        </a-button>
      </a-form>

      <a-button class="desktop-mfa-challenge__back" type="link" @click="returnToLogin">
        <template #icon><arrow-left-outlined /></template>
        返回登录
      </a-button>
    </section>
  </main>
</template>

<style scoped>
.desktop-mfa-challenge {
  display: grid;
  min-height: 100vh;
  padding: 40px;
  background: linear-gradient(90deg, #176b52 0 12px, transparent 12px), var(--color-canvas);
  grid-template-rows: auto 1fr;
}

.desktop-mfa-challenge__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--color-brand-active);
  font-size: 20px;
  font-weight: 700;
}

.desktop-mfa-challenge__brand img {
  border-radius: 8px;
}

.desktop-mfa-challenge__panel {
  align-self: center;
  width: 440px;
  margin: 0 auto 88px;
  padding: 36px 40px 30px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 20px 56px rgb(31 41 55 / 10%);
}

.desktop-mfa-challenge__icon {
  color: var(--color-brand);
  font-size: 40px;
}

.desktop-mfa-challenge__panel h1 {
  margin: 14px 0 6px;
  font-size: 26px;
}

.desktop-mfa-challenge__panel > p {
  margin: 0 0 24px;
  color: var(--color-text-secondary);
}

.desktop-mfa-challenge__input :deep(input) {
  font-size: 30px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  text-align: center;
}

.desktop-mfa-challenge__back {
  display: flex;
  margin: 18px auto 0;
}
</style>
