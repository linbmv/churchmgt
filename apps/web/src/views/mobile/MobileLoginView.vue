<script setup lang="ts">
import type { LoginRequestDto } from '@pacams/shared';
import {
  Button as VanButton,
  CellGroup as VanCellGroup,
  Field as VanField,
  Form as VanForm,
  Icon as VanIcon,
} from 'vant';
import { reactive, ref } from 'vue';

import { useAuth } from '@/composables/useAuth';

const form = reactive<LoginRequestDto>({
  phone: '',
  password: '',
});
const showPassword = ref(false);
const { isSubmitting, login } = useAuth();

const phoneRules = [
  { required: true, message: '请输入手机号' },
  { pattern: /^\+?[0-9][0-9 -]{5,19}$/, message: '请输入正确的手机号' },
];
const passwordRules = [{ required: true, message: '请输入密码' }];

function handleSubmit(): void {
  void login({ phone: form.phone.trim(), password: form.password });
}
</script>

<template>
  <main class="mobile-auth min-h-screen px-5 pb-8 pt-12">
    <header class="mobile-auth__brand">
      <img class="mobile-auth__logo" src="/favicon.svg" alt="" width="64" height="64" />
      <div>
        <p class="mobile-auth__name">泛亚聚会管理</p>
        <p class="mobile-auth__caption">平安，欢迎回来</p>
      </div>
    </header>

    <section class="mobile-auth__panel" aria-labelledby="mobile-login-title">
      <h1 id="mobile-login-title">登录</h1>
      <van-form validate-trigger="onSubmit" @submit="handleSubmit">
        <van-cell-group inset>
          <van-field
            v-model="form.phone"
            name="phone"
            type="tel"
            label="手机号"
            placeholder="请输入手机号"
            autocomplete="username"
            maxlength="20"
            clearable
            :rules="phoneRules"
          />
          <van-field
            v-model="form.password"
            name="password"
            :type="showPassword ? 'text' : 'password'"
            label="密码"
            placeholder="请输入密码"
            autocomplete="current-password"
            maxlength="72"
            :rules="passwordRules"
          >
            <template #right-icon>
              <button
                class="password-toggle"
                type="button"
                :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                @click="showPassword = !showPassword"
              >
                <van-icon :name="showPassword ? 'closed-eye' : 'eye-o'" size="24" />
              </button>
            </template>
          </van-field>
        </van-cell-group>

        <van-button
          class="mobile-auth__submit"
          block
          round
          type="primary"
          native-type="submit"
          :loading="isSubmitting"
          loading-text="正在登录"
        >
          登录
        </van-button>
      </van-form>
    </section>
  </main>
</template>

<style scoped>
.mobile-auth {
  background: linear-gradient(180deg, #eef8f4 0, #f5f7f6 42%, #f5f7f6 100%);
}

.mobile-auth__brand {
  display: flex;
  align-items: center;
  gap: 16px;
  width: min(100%, 520px);
  margin: 0 auto 32px;
}

.mobile-auth__logo {
  flex: none;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(23 107 82 / 18%);
}

.mobile-auth__name,
.mobile-auth__caption {
  margin: 0;
}

.mobile-auth__name {
  color: var(--color-brand-active);
  font-size: 24px;
  font-weight: 700;
}

.mobile-auth__caption {
  color: var(--color-text-secondary);
  font-size: var(--font-size-standard);
}

.mobile-auth__panel {
  width: min(100%, 520px);
  margin: 0 auto;
  padding: 24px 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 16px 40px rgb(31 41 55 / 8%);
}

.mobile-auth__panel h1 {
  margin: 0 20px 20px;
  font-size: 28px;
  line-height: 1.35;
}

.mobile-auth__panel :deep(.van-cell-group--inset) {
  margin: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.mobile-auth__panel :deep(.van-field__label) {
  width: 4.5em;
  color: var(--color-text);
}

.mobile-auth__submit {
  width: calc(100% - 40px);
  min-height: 52px;
  margin: 28px 20px 0;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}

.password-toggle {
  display: grid;
  width: var(--touch-target-size);
  min-width: var(--touch-target-size);
  height: var(--touch-target-size);
  margin: -12px;
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  place-items: center;
}
</style>
