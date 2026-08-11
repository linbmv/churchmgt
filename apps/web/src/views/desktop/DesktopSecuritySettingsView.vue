<script setup lang="ts">
import { ArrowLeftOutlined } from '@ant-design/icons-vue';
import { Button as AButton } from 'ant-design-vue';
import { useRouter } from 'vue-router';

import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';
import DesktopMfaSettingsPanel from '@/views/desktop/mfa/DesktopMfaSettingsPanel.vue';

const router = useRouter();

function goHome(): void {
  void router.push({ name: 'desktop-home' });
}
</script>

<template>
  <desktop-management-shell selected="settings" title="账号安全">
    <section class="security-settings" aria-labelledby="security-settings-title">
      <header class="security-settings__header">
        <div>
          <h1 id="security-settings-title">账号安全</h1>
          <p>管理当前账号的双重验证与登录保护。</p>
        </div>
        <a-button aria-label="返回首页" @click="goHome">
          <template #icon><arrow-left-outlined /></template>
          返回首页
        </a-button>
      </header>
      <desktop-mfa-settings-panel />
    </section>
  </desktop-management-shell>
</template>

<style scoped>
.security-settings {
  width: min(920px, 100%);
  margin: 0 auto;
}

.security-settings__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 20px;
}

.security-settings__header h1,
.security-settings__header p {
  margin: 0;
}

.security-settings__header h1 {
  font-size: 24px;
  line-height: 1.4;
}

.security-settings__header p {
  margin-top: 5px;
  color: var(--color-text-secondary);
}

@media (max-width: 640px) {
  .security-settings__header {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
