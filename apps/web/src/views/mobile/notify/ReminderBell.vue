<script setup lang="ts">
import type { ReminderItemDto } from '@pacams/shared';
import { BellOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import {
  Badge as ABadge,
  Button as AButton,
  Dropdown as ADropdown,
  Empty as AEmpty,
  Spin as ASpin,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { onMounted, ref } from 'vue';

import { notifyApi, reminderDescription, reminderTitle, reminderTypeLabel } from './notifyApi';

const reminders = ref<ReminderItemDto[]>([]);
const loading = ref(false);
const loadFailed = ref(false);

async function loadReminders(): Promise<void> {
  loading.value = true;
  loadFailed.value = false;
  try {
    reminders.value = (await notifyApi.list(false)).items;
  } catch {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void loadReminders();
});
</script>

<template>
  <a-dropdown :trigger="['click']" placement="bottomRight">
    <a-tooltip title="查看通知">
      <a-badge :count="reminders.length" :overflow-count="99" :offset="[-3, 4]">
        <a-button type="text" shape="circle" aria-label="查看通知">
          <template #icon><bell-outlined /></template>
        </a-button>
      </a-badge>
    </a-tooltip>

    <template #overlay>
      <section class="reminder-dropdown" aria-label="通知列表" @click.stop>
        <header>
          <div>
            <strong>通知中心</strong>
            <span>共 {{ reminders.length }} 条提醒</span>
          </div>
          <a-tooltip title="刷新通知">
            <a-button
              type="text"
              shape="circle"
              aria-label="刷新通知"
              :loading="loading"
              @click="loadReminders"
            >
              <template #icon><reload-outlined /></template>
            </a-button>
          </a-tooltip>
        </header>

        <div v-if="loading && reminders.length === 0" class="reminder-dropdown__state">
          <a-spin tip="正在加载通知" />
        </div>
        <div v-else-if="loadFailed" class="reminder-dropdown__state">
          <a-empty :image="AEmpty.PRESENTED_IMAGE_SIMPLE" description="通知加载失败">
            <a-button type="link" @click="loadReminders">重新加载</a-button>
          </a-empty>
        </div>
        <a-empty
          v-else-if="reminders.length === 0"
          class="reminder-dropdown__state"
          :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
          description="暂无提醒"
        />
        <div v-else class="reminder-dropdown__list">
          <article v-for="item in reminders.slice(0, 8)" :key="item.id">
            <span>{{ reminderTypeLabel(item) }}</span>
            <strong>{{ reminderTitle(item) }}</strong>
            <p>{{ reminderDescription(item) }}</p>
          </article>
        </div>
      </section>
    </template>
  </a-dropdown>
</template>

<style scoped>
.reminder-dropdown {
  width: min(380px, calc(100vw - 24px));
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: 0 10px 30px rgb(31 41 55 / 16%);
}

.reminder-dropdown > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 14px;
  border-bottom: 1px solid var(--color-border);
}

.reminder-dropdown > header div {
  display: flex;
  min-width: 0;
  flex-direction: column;
}

.reminder-dropdown > header strong {
  font-size: 16px;
}

.reminder-dropdown > header span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.reminder-dropdown__state {
  display: grid;
  min-height: 180px;
  place-items: center;
}

.reminder-dropdown__list {
  max-height: 430px;
  overflow-y: auto;
}

.reminder-dropdown__list article {
  display: grid;
  gap: 2px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-border);
}

.reminder-dropdown__list article:last-child {
  border-bottom: 0;
}

.reminder-dropdown__list article > span {
  color: var(--color-brand-active);
  font-size: 12px;
  font-weight: 700;
}

.reminder-dropdown__list article > strong {
  overflow-wrap: anywhere;
  font-size: 14px;
}

.reminder-dropdown__list article > p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
</style>
