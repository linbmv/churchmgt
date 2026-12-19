<script setup lang="ts">
import { LockOutlined, LogoutOutlined, SafetyCertificateOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  InputPassword as AInputPassword,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { Rule } from 'ant-design-vue/es/form';
import { reactive } from 'vue';

import { useAuth } from '@/composables/useAuth';

const form = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});
const { changePassword, isSubmitting, logout } = useAuth();

const validateConfirmation = async (_rule: unknown, value: string): Promise<void> => {
  if (!value) {
    return Promise.reject(new Error('请再次输入新密码'));
  }
  if (value !== form.newPassword) {
    return Promise.reject(new Error('两次输入的密码不一致'));
  }
};

const rules: Record<string, Rule[]> = {
  currentPassword: [
    { required: true, message: '请输入当前密码', trigger: 'blur' },
    { max: 256, message: '当前密码不能超过 256 位', trigger: 'blur' },
  ],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 12, max: 256, message: '新密码需要 12 至 256 位', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    { min: 12, max: 256, message: '新密码需要 12 至 256 位', trigger: 'blur' },
    { validator: validateConfirmation, trigger: 'blur' },
  ],
};

function handleSubmit(): void {
  void changePassword(form.currentPassword, form.newPassword);
}
</script>

<template>
  <main class="desktop-password">
    <header class="desktop-password__header">
      <div class="desktop-password__brand">
        <img src="/favicon.svg" alt="" width="44" height="44" />
        <span>泛亚聚会管理</span>
      </div>
      <a-tooltip title="退出登录">
        <a-button type="text" shape="circle" aria-label="退出登录" @click="logout">
          <template #icon><logout-outlined /></template>
        </a-button>
      </a-tooltip>
    </header>

    <section class="desktop-password__panel" aria-labelledby="desktop-password-title">
      <safety-certificate-outlined class="desktop-password__icon" />
      <h1 id="desktop-password-title">请设置新密码</h1>
      <p>首次登录需要更新密码后才能继续。</p>

      <a-form :model="form" :rules="rules" layout="vertical" @finish="handleSubmit">
        <a-form-item label="当前密码" name="currentPassword">
          <a-input-password
            v-model:value="form.currentPassword"
            size="large"
            placeholder="请输入当前密码"
            autocomplete="current-password"
            :maxlength="256"
          >
            <template #prefix><lock-outlined /></template>
          </a-input-password>
        </a-form-item>

        <a-form-item label="新密码" name="newPassword">
          <a-input-password
            v-model:value="form.newPassword"
            size="large"
            placeholder="12 至 256 位"
            autocomplete="new-password"
            :maxlength="256"
          >
            <template #prefix><lock-outlined /></template>
          </a-input-password>
        </a-form-item>

        <a-form-item label="确认新密码" name="confirmPassword">
          <a-input-password
            v-model:value="form.confirmPassword"
            size="large"
            placeholder="请再次输入"
            autocomplete="new-password"
            :maxlength="256"
          >
            <template #prefix><lock-outlined /></template>
          </a-input-password>
        </a-form-item>

        <a-button
          class="desktop-password__submit"
          type="primary"
          size="large"
          html-type="submit"
          block
          :loading="isSubmitting"
        >
          保存新密码
        </a-button>
      </a-form>
    </section>
  </main>
</template>

<style scoped>
.desktop-password {
  min-height: 100vh;
  background: var(--color-canvas);
}

.desktop-password__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 72px;
  padding: 0 40px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.desktop-password__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--color-brand-active);
  font-size: 20px;
  font-weight: 700;
}

.desktop-password__brand img {
  border-radius: 8px;
}

.desktop-password__panel {
  width: 480px;
  margin: 72px auto;
  padding: 36px 40px 40px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 16px 44px rgb(31 41 55 / 8%);
}

.desktop-password__icon {
  color: var(--color-brand);
  font-size: 40px;
}

.desktop-password__panel h1 {
  margin: 16px 0 8px;
  font-size: 26px;
}

.desktop-password__panel > p {
  margin: 0 0 28px;
  color: var(--color-text-secondary);
}

.desktop-password__submit {
  min-height: 48px;
  margin-top: 4px;
  background: var(--color-brand);
  font-weight: 600;
}
</style>
