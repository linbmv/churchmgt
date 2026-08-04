<script setup lang="ts">
import type { LoginRequestDto } from '@pacams/shared';
import { LockOutlined, MobileOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  InputPassword as AInputPassword,
} from 'ant-design-vue';
import type { Rule } from 'ant-design-vue/es/form';
import { reactive } from 'vue';

import { useAuth } from '@/composables/useAuth';

const form = reactive<LoginRequestDto>({
  phone: '',
  password: '',
});
const { isSubmitting, login } = useAuth();

const rules: Record<string, Rule[]> = {
  phone: [
    { required: true, message: '请输入手机号', trigger: 'blur' },
    { pattern: /^\+?[0-9][0-9 -]{5,19}$/, message: '请输入正确的手机号', trigger: 'blur' },
  ],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
};

function handleSubmit(): void {
  void login({ phone: form.phone.trim(), password: form.password });
}
</script>

<template>
  <main class="desktop-auth">
    <header class="desktop-auth__brand">
      <img src="/favicon.svg" alt="" width="48" height="48" />
      <span>泛亚聚会管理</span>
    </header>

    <section class="desktop-auth__panel" aria-labelledby="desktop-login-title">
      <div class="desktop-auth__heading">
        <h1 id="desktop-login-title">登录</h1>
        <p>使用手机号进入管理系统</p>
      </div>

      <a-form :model="form" :rules="rules" layout="vertical" @finish="handleSubmit">
        <a-form-item label="手机号" name="phone">
          <a-input
            v-model:value="form.phone"
            size="large"
            type="tel"
            placeholder="请输入手机号"
            autocomplete="username"
            :maxlength="20"
          >
            <template #prefix><mobile-outlined /></template>
          </a-input>
        </a-form-item>

        <a-form-item label="密码" name="password">
          <a-input-password
            v-model:value="form.password"
            size="large"
            placeholder="请输入密码"
            autocomplete="current-password"
            :maxlength="72"
          >
            <template #prefix><lock-outlined /></template>
          </a-input-password>
        </a-form-item>

        <a-button
          class="desktop-auth__submit"
          type="primary"
          size="large"
          html-type="submit"
          block
          :loading="isSubmitting"
        >
          登录
        </a-button>
      </a-form>
    </section>
  </main>
</template>

<style scoped>
.desktop-auth {
  display: grid;
  min-height: 100vh;
  padding: 40px;
  background:
    linear-gradient(90deg, #176b52 0 12px, transparent 12px),
    #f5f7f6;
  grid-template-rows: auto 1fr;
}

.desktop-auth__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--color-brand-active);
  font-size: 20px;
  font-weight: 700;
}

.desktop-auth__brand img {
  border-radius: 8px;
}

.desktop-auth__panel {
  align-self: center;
  width: 440px;
  margin: 0 auto 88px;
  padding: 36px 40px 40px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 20px 56px rgb(31 41 55 / 10%);
}

.desktop-auth__heading {
  margin-bottom: 28px;
}

.desktop-auth__heading h1,
.desktop-auth__heading p {
  margin: 0;
}

.desktop-auth__heading h1 {
  font-size: 28px;
  line-height: 1.4;
}

.desktop-auth__heading p {
  margin-top: 8px;
  color: var(--color-text-secondary);
  font-size: 16px;
}

.desktop-auth__submit {
  min-height: 48px;
  margin-top: 4px;
  background: var(--color-brand);
  font-weight: 600;
}
</style>
