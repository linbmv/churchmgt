<script setup lang="ts">
import { ReminderType, type ReminderItemDto } from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  PullRefresh as VanPullRefresh,
  Tab as VanTab,
  Tabs as VanTabs,
} from 'vant';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  notifyApi,
  reminderDescription,
  reminderIcon,
  reminderTabs,
  reminderTitle,
  reminderTypeLabel,
} from './notifyApi';

const router = useRouter();
const activeType = ref<string>(ReminderType.Birthday);
const reminders = ref<ReminderItemDto[]>([]);
const loading = ref(false);
const refreshing = ref(false);
const loadFailed = ref(false);

const visibleReminders = computed(() =>
  reminders.value.filter((item) => item.type === activeType.value),
);

function reminderCount(type: string): number {
  return reminders.value.filter((item) => item.type === type).length;
}

async function loadReminders(showError = true): Promise<void> {
  loadFailed.value = false;
  try {
    reminders.value = (await notifyApi.list(showError)).items;
  } catch {
    loadFailed.value = true;
  }
}

async function refresh(): Promise<void> {
  refreshing.value = true;
  await loadReminders();
  refreshing.value = false;
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

onMounted(async () => {
  loading.value = true;
  await loadReminders();
  loading.value = false;
});
</script>

<template>
  <main class="notify-page">
    <van-nav-bar title="通知中心" left-arrow safe-area-inset-top @click-left="goHome">
      <template #right>
        <button
          class="notify-page__refresh"
          type="button"
          aria-label="刷新通知"
          :disabled="loading || refreshing"
          @click="refresh"
        >
          <van-icon name="replay" size="25" />
        </button>
      </template>
    </van-nav-bar>

    <van-tabs v-model:active="activeType" class="notify-tabs" sticky>
      <van-tab
        v-for="tab in reminderTabs"
        :key="tab.value"
        :name="tab.value"
        :title="`${tab.shortLabel} ${reminderCount(tab.value)}`"
      />
    </van-tabs>

    <div v-if="loading" class="notify-page__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载提醒</van-loading>
    </div>

    <van-pull-refresh v-else v-model="refreshing" class="notify-page__content" @refresh="refresh">
      <div v-if="loadFailed" class="notify-page__state">
        <van-empty image-size="92" description="提醒加载失败">
          <button type="button" @click="refresh">重新加载</button>
        </van-empty>
      </div>

      <van-empty
        v-else-if="visibleReminders.length === 0"
        class="notify-page__state"
        image-size="92"
        :description="`暂无${reminderTabs.find((tab) => tab.value === activeType)?.label ?? '提醒'}`"
      />

      <section
        v-else
        class="reminder-list"
        :aria-label="`${reminderTypeLabel(visibleReminders[0]!)}列表`"
      >
        <article
          v-for="item in visibleReminders"
          :key="item.id"
          class="reminder-item"
          :class="`reminder-item--${item.type}`"
        >
          <span class="reminder-item__icon" aria-hidden="true">
            <van-icon :name="reminderIcon(item)" size="27" />
          </span>
          <div>
            <span>{{ reminderTypeLabel(item) }}</span>
            <h1>{{ reminderTitle(item) }}</h1>
            <p>{{ reminderDescription(item) }}</p>
          </div>
        </article>
      </section>
    </van-pull-refresh>
  </main>
</template>

<style scoped>
.notify-page {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
  flex-direction: column;
}

.notify-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.notify-page :deep(.van-nav-bar__title),
.notify-tabs :deep(.van-tab) {
  font-size: var(--app-font-size);
}

.notify-page__refresh {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.notify-page__refresh:disabled {
  opacity: 0.45;
}

.notify-tabs {
  --van-tabs-bottom-bar-color: var(--color-brand);
  --van-tab-active-text-color: var(--color-brand-active);
}

.notify-page__loading,
.notify-page__state {
  display: grid;
  min-height: 360px;
  place-items: center;
}

.notify-page__content {
  min-height: 0;
  flex: 1;
}

.notify-page__state button {
  min-height: var(--touch-target-size);
  padding: 8px 18px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-brand-active);
  font-weight: 700;
}

.reminder-list {
  display: grid;
  gap: 10px;
  padding: 14px 12px 28px;
}

.reminder-item {
  display: grid;
  min-width: 0;
  grid-template-columns: 48px minmax(0, 1fr);
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
}

.reminder-item--absence {
  border-left-color: var(--color-danger);
}

.reminder-item--meeting_24h {
  border-left-color: var(--color-accent);
}

.reminder-item__icon {
  display: grid;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  place-items: center;
}

.reminder-item--absence .reminder-item__icon {
  background: #fce7e7;
  color: var(--color-danger);
}

.reminder-item--meeting_24h .reminder-item__icon {
  background: #fff1d9;
  color: #99550e;
}

.reminder-item div {
  min-width: 0;
}

.reminder-item div > span {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.reminder-item h1,
.reminder-item p {
  margin: 0;
}

.reminder-item h1 {
  margin-top: 2px;
  font-size: var(--app-font-size);
  line-height: 1.45;
}

.reminder-item p {
  margin-top: 5px;
  color: var(--color-text-secondary);
  font-size: 16px;
  line-height: 1.55;
}
</style>
