<script setup lang="ts">
import {
  Button as VanButton,
  CellGroup as VanCellGroup,
  Field as VanField,
  Form as VanForm,
  NavBar as VanNavBar,
} from 'vant';
import { reactive } from 'vue';

import { useAuth } from '@/composables/useAuth';

const form = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});
const { changePassword, isSubmitting, logout } = useAuth();

const currentPasswordRules = [
  { required: true, message: '请输入当前密码' },
  { validator: (value: string) => Array.from(value).length <= 256, message: '当前密码不能超过 256 位' },
];
const passwordLengthRule = {
  validator: (value: string) => {
    const length = Array.from(value).length;
    return length >= 12 && length <= 256;
  },
  message: '新密码需要 12 至 256 位',
};
const passwordRules = [
  { required: true, message: '请输入新密码' },
  passwordLengthRule,
];
const confirmRules = [
  { required: true, message: '请再次输入新密码' },
  passwordLengthRule,
  { validator: (value: string) => value === form.newPassword, message: '两次输入的密码不一致' },
];

function handleSubmit(): void {
  void changePassword(form.currentPassword, form.newPassword);
}
</script>

<template>
  <main class="mobile-password min-h-screen">
    <van-nav-bar title="账户安全" safe-area-inset-top>
      <template #right>
        <button class="mobile-password__logout" type="button" @click="logout">退出</button>
      </template>
    </van-nav-bar>

    <section class="mobile-password__content" aria-labelledby="mobile-password-title">
      <img src="/favicon.svg" alt="" width="56" height="56" />
      <h1 id="mobile-password-title">请设置新密码</h1>
      <p>首次登录需要更新密码后才能继续。</p>

      <van-form validate-trigger="onSubmit" @submit="handleSubmit">
        <van-cell-group inset>
          <van-field
            v-model="form.currentPassword"
            name="currentPassword"
            type="password"
            label="当前密码"
            placeholder="请输入当前密码"
            autocomplete="current-password"
            maxlength="256"
            :rules="currentPasswordRules"
          />
          <van-field
            v-model="form.newPassword"
            name="newPassword"
            type="password"
            label="新密码"
            placeholder="12 至 256 位"
            autocomplete="new-password"
            maxlength="256"
            :rules="passwordRules"
          />
          <van-field
            v-model="form.confirmPassword"
            name="confirmPassword"
            type="password"
            label="确认密码"
            placeholder="请再次输入"
            autocomplete="new-password"
            maxlength="256"
            :rules="confirmRules"
          />
        </van-cell-group>

        <van-button
          class="mobile-password__submit"
          block
          round
          type="primary"
          native-type="submit"
          :loading="isSubmitting"
          loading-text="正在保存"
        >
          保存新密码
        </van-button>
      </van-form>
    </section>
  </main>
</template>

<style scoped>
.mobile-password {
  background: var(--color-canvas);
}

.mobile-password :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-password__logout {
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
}

.mobile-password__content {
  width: min(100%, 520px);
  margin: 0 auto;
  padding: 40px 0 32px;
}

.mobile-password__content > img {
  display: block;
  margin: 0 20px 18px;
  border-radius: 8px;
}

.mobile-password__content h1,
.mobile-password__content > p {
  margin-right: 20px;
  margin-left: 20px;
}

.mobile-password__content h1 {
  margin-top: 0;
  margin-bottom: 8px;
  font-size: 28px;
  line-height: 1.4;
}

.mobile-password__content > p {
  margin-top: 0;
  margin-bottom: 28px;
  color: var(--color-text-secondary);
}

.mobile-password__content :deep(.van-cell-group--inset) {
  margin: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.mobile-password__content :deep(.van-field__label) {
  width: 5.5em;
}

.mobile-password__submit {
  width: calc(100% - 40px);
  min-height: 52px;
  margin: 28px 20px 0;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}
</style>
