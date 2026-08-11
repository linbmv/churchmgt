<script setup lang="ts">
import { LogoutOutlined } from '@ant-design/icons-vue';
import { Button as AButton, Tooltip as ATooltip } from 'ant-design-vue';
import { watch } from 'vue';
import { useRouter } from 'vue-router';

import { useAuth } from '@/composables/useAuth';
import { useAuthStore } from '@/stores/auth';

import DesktopMfaSettingsPanel from './DesktopMfaSettingsPanel.vue';

const router = useRouter();
const authStore = useAuthStore();
const { logout } = useAuth();

async function continueToHome(): Promise<void> {
  await router.replace({ name: 'desktop-home' });
}

watch(
  () => authStore.mfaEnabled,
  (enabled) => {
    if (enabled) void continueToHome();
  },
  { immediate: true },
);
</script>

<template>
  <main class="desktop-mfa-setup">
    <header class="desktop-mfa-setup__header">
      <div class="desktop-mfa-setup__brand">
        <img src="/favicon.svg" alt="" width="44" height="44" />
        <span>泛亚聚会管理</span>
      </div>
      <a-tooltip title="退出登录">
        <a-button type="text" shape="circle" aria-label="退出登录" @click="logout">
          <template #icon><logout-outlined /></template>
        </a-button>
      </a-tooltip>
    </header>

    <section class="desktop-mfa-setup__content" aria-labelledby="desktop-mfa-setup-title">
      <div class="desktop-mfa-setup__heading">
        <h1 id="desktop-mfa-setup-title">设置双重验证</h1>
        <p>管理员账号需要先绑定验证器。</p>
      </div>
      <desktop-mfa-settings-panel enforced @enabled="continueToHome" />
    </section>
  </main>
</template>

<style scoped>
.desktop-mfa-setup {
  min-height: 100vh;
  background: var(--color-canvas);
}

.desktop-mfa-setup__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 72px;
  padding: 0 40px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.desktop-mfa-setup__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--color-brand-active);
  font-size: 20px;
  font-weight: 700;
}

.desktop-mfa-setup__brand img {
  border-radius: 8px;
}

.desktop-mfa-setup__content {
  width: min(920px, calc(100% - 64px));
  margin: 42px auto;
}

.desktop-mfa-setup__heading {
  margin-bottom: 20px;
}

.desktop-mfa-setup__heading h1,
.desktop-mfa-setup__heading p {
  margin: 0;
}

.desktop-mfa-setup__heading h1 {
  font-size: 26px;
}

.desktop-mfa-setup__heading p {
  margin-top: 5px;
  color: var(--color-text-secondary);
}
</style>
