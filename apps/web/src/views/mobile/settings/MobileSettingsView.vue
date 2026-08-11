<script setup lang="ts">
import { Button as VanButton, Icon as VanIcon, NavBar as VanNavBar, showConfirmDialog } from 'vant';
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { useAuth } from '@/composables/useAuth';
import { useSettingsStore, type FontSizeLevel } from '@/stores/settings';

import MobileMfaSettingsPanel from '@/views/mobile/mfa/MobileMfaSettingsPanel.vue';
import ScheduleNotificationPreferences from '@/views/mobile/schedules/ScheduleNotificationPreferences.vue';

const fontOptions: readonly {
  value: FontSizeLevel;
  label: string;
  description: string;
}[] = [
  { value: 'standard', label: '标准', description: '适合大多数手机' },
  { value: 'large', label: '大号', description: '阅读更轻松' },
  { value: 'extra-large', label: '超大号', description: '文字最醒目' },
];

const router = useRouter();
const settingsStore = useSettingsStore();
const { logout } = useAuth();
const selectedFontSize = computed({
  get: () => settingsStore.fontSize,
  set: (value: FontSizeLevel) => settingsStore.setFontSize(value),
});

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

async function confirmLogout(): Promise<void> {
  try {
    await showConfirmDialog({
      title: '退出登录',
      message: '确定要退出当前账号吗？',
      confirmButtonText: '确认退出',
      cancelButtonText: '取消',
      closeOnClickOverlay: false,
    });
    await logout();
  } catch {
    return;
  }
}
</script>

<template>
  <main class="settings-page">
    <van-nav-bar title="设置" left-arrow safe-area-inset-top @click-left="goHome" />

    <section class="settings-section" aria-labelledby="font-size-title">
      <header>
        <h1 id="font-size-title">字号大小</h1>
        <p>选择后立即应用，并在下次打开时保持。</p>
      </header>

      <div class="font-size-segments" role="radiogroup" aria-label="字号大小">
        <button
          v-for="option in fontOptions"
          :key="option.value"
          type="button"
          role="radio"
          :class="{ 'font-size-segment--active': selectedFontSize === option.value }"
          :aria-checked="selectedFontSize === option.value"
          @click="selectedFontSize = option.value"
        >
          <span>{{ option.label }}</span>
          <small>{{ option.description }}</small>
          <van-icon
            :name="selectedFontSize === option.value ? 'success' : 'circle'"
            size="23"
            aria-hidden="true"
          />
        </button>
      </div>

      <div class="font-preview" aria-live="polite">
        <span>字号预览</span>
        <strong>平安，愿你今天喜乐充足。</strong>
      </div>
    </section>

    <mobile-mfa-settings-panel />
    <schedule-notification-preferences />

    <section class="account-section" aria-labelledby="account-title">
      <h2 id="account-title">账号</h2>
      <van-button block plain type="danger" size="large" @click="confirmLogout">
        退出登录
      </van-button>
    </section>
  </main>
</template>

<style scoped>
.settings-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 32px;
  background: var(--color-canvas);
}

.settings-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.settings-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.settings-section,
.account-section {
  padding: 20px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.settings-section h1,
.settings-section p,
.account-section h2 {
  margin: 0;
}

.settings-section h1,
.account-section h2 {
  font-size: var(--app-font-size);
  line-height: 1.45;
}

.settings-section header p {
  margin-top: 4px;
  color: var(--color-text-secondary);
  font-size: 15px;
}

.font-size-segments {
  display: grid;
  overflow: hidden;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 18px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.font-size-segments button {
  display: grid;
  min-width: 0;
  min-height: 104px;
  align-content: center;
  justify-items: center;
  gap: 4px;
  padding: 10px 5px;
  border: 0;
  border-right: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
}

.font-size-segments button:last-child {
  border-right: 0;
}

.font-size-segments button span {
  font-weight: 700;
}

.font-size-segments button small {
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.35;
}

.font-size-segments .font-size-segment--active {
  background: #e0f2ea;
  color: var(--color-brand-active);
}

.font-preview {
  display: grid;
  gap: 5px;
  margin-top: 18px;
  padding: 15px;
  border-left: 4px solid var(--color-brand);
  background: var(--color-canvas);
}

.font-preview span {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.font-preview strong {
  font-size: var(--app-font-size);
}

.account-section {
  margin-top: 12px;
}

.account-section h2 {
  margin-bottom: 14px;
}

@media (max-width: 360px) {
  .font-size-segments {
    grid-template-columns: 1fr;
  }

  .font-size-segments button {
    min-height: 76px;
    border-right: 0;
    border-bottom: 1px solid var(--color-border);
  }

  .font-size-segments button:last-child {
    border-bottom: 0;
  }
}
</style>
