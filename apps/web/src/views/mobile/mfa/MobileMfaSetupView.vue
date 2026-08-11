<script setup lang="ts">
import { NavBar as VanNavBar } from 'vant';
import { watch } from 'vue';
import { useRouter } from 'vue-router';

import { useAuth } from '@/composables/useAuth';
import { useAuthStore } from '@/stores/auth';

import MobileMfaSettingsPanel from './MobileMfaSettingsPanel.vue';

const router = useRouter();
const authStore = useAuthStore();
const { logout } = useAuth();

async function continueToHome(): Promise<void> {
  await router.replace({ name: 'mobile-home' });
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
  <main class="mobile-mfa-setup">
    <van-nav-bar title="账户安全" safe-area-inset-top>
      <template #right>
        <button class="mobile-mfa-setup__logout" type="button" @click="logout">退出</button>
      </template>
    </van-nav-bar>

    <section class="mobile-mfa-setup__content" aria-labelledby="mobile-mfa-setup-title">
      <header>
        <img src="/favicon.svg" alt="" width="52" height="52" />
        <div>
          <h1 id="mobile-mfa-setup-title">设置双重验证</h1>
          <p>管理员账号需要先绑定验证器。</p>
        </div>
      </header>
      <mobile-mfa-settings-panel enforced @enabled="continueToHome" />
    </section>
  </main>
</template>

<style scoped>
.mobile-mfa-setup {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 32px;
  background: var(--color-canvas);
}

.mobile-mfa-setup :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-mfa-setup :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-mfa-setup__logout {
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
}

.mobile-mfa-setup__content {
  width: min(100%, 520px);
  margin: 0 auto;
}

.mobile-mfa-setup__content > header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 28px 20px 24px;
}

.mobile-mfa-setup__content > header img {
  flex: none;
  border-radius: 8px;
}

.mobile-mfa-setup__content h1,
.mobile-mfa-setup__content p {
  margin: 0;
}

.mobile-mfa-setup__content h1 {
  font-size: 25px;
  line-height: 1.4;
}

.mobile-mfa-setup__content p {
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 15px;
}
</style>
