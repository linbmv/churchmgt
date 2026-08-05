<script setup lang="ts">
import { ReloadOutlined, RollbackOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Empty as AEmpty,
  Modal as AModal,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import SystemNav from './SystemNav.vue';
import { trashApi, type TrashListItem } from './systemApi';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;
const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const items = ref<TrashListItem[]>([]);
const loading = ref(false);
const restoring = ref(false);
const pendingRestore = ref<TrashListItem | null>(null);
const contacts = computed(() => items.value.filter((item) => item.entity === 'people'));

const columns: TableColumnType<TrashListItem>[] = [
  { title: '联系人', dataIndex: 'displayName', key: 'displayName', minWidth: 180 },
  { title: '删除时间', key: 'deletedAt', width: 190 },
  { title: '删除人', key: 'deletedBy', minWidth: 160 },
  { title: '剩余天数', key: 'remainingDays', width: 130 },
  { title: '操作', key: 'action', width: 110, fixed: 'right' },
];

async function loadTrash(): Promise<void> {
  loading.value = true;
  try {
    items.value = await trashApi.list();
  } finally {
    loading.value = false;
  }
}

function trashRecord(record: Record<string, unknown>): TrashListItem {
  return record as unknown as TrashListItem;
}

function formatDeletedAt(value: string): string {
  return dateTimeFormatter.format(new Date(value));
}

function deletedBy(record: TrashListItem): string {
  return record.deletedByName || record.deletedBy || '未记录';
}

function remainingDays(record: TrashListItem): number {
  return Math.max(
    0,
    Math.ceil((new Date(record.purgeAt).getTime() - Date.now()) / DAY_MILLISECONDS),
  );
}

function remainingColor(days: number): string {
  if (days <= 3) return 'red';
  if (days <= 7) return 'orange';
  return 'green';
}

function requestRestore(record: Record<string, unknown>): void {
  pendingRestore.value = trashRecord(record);
}

async function confirmRestore(): Promise<void> {
  if (!pendingRestore.value) return;
  restoring.value = true;
  try {
    await trashApi.restore(pendingRestore.value.entity, pendingRestore.value.entityId);
    notifySuccess(`已恢复联系人“${pendingRestore.value.displayName}”`);
    pendingRestore.value = null;
    await loadTrash();
  } finally {
    restoring.value = false;
  }
}

onMounted(() => {
  void loadTrash();
});
</script>

<template>
  <desktop-management-shell selected="system" title="系统管理">
    <system-nav active="trash" />

    <section class="trash-panel" aria-labelledby="trash-title">
      <header>
        <div>
          <h1 id="trash-title">联系人回收站</h1>
          <p>联系人删除后保留 30 天，恢复后将重新出现在联系人列表中。</p>
        </div>
        <a-tooltip title="刷新回收站">
          <a-button :loading="loading" aria-label="刷新回收站" @click="loadTrash">
            <template #icon><reload-outlined /></template>
            刷新
          </a-button>
        </a-tooltip>
      </header>

      <a-empty
        v-if="!loading && contacts.length === 0"
        class="trash-panel__empty"
        description="回收站中没有已删除的联系人"
      />
      <a-table
        v-else
        :columns="columns"
        :data-source="contacts"
        :loading="loading"
        :pagination="{ pageSize: 20, showSizeChanger: false }"
        row-key="id"
        :scroll="{ x: 820 }"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'deletedAt'">
            {{ formatDeletedAt(trashRecord(record).deletedAt) }}
          </template>
          <template v-else-if="column.key === 'deletedBy'">
            {{ deletedBy(trashRecord(record)) }}
          </template>
          <template v-else-if="column.key === 'remainingDays'">
            <a-tag :color="remainingColor(remainingDays(trashRecord(record)))">
              剩余 {{ remainingDays(trashRecord(record)) }} 天
            </a-tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <a-button type="link" @click="requestRestore(record)">
              <template #icon><rollback-outlined /></template>
              恢复
            </a-button>
          </template>
        </template>
      </a-table>
    </section>

    <a-modal
      :open="Boolean(pendingRestore)"
      title="确认恢复联系人"
      ok-text="确认恢复"
      cancel-text="取消"
      :confirm-loading="restoring"
      @ok="confirmRestore"
      @cancel="pendingRestore = null"
    >
      <p>确定恢复联系人“{{ pendingRestore?.displayName }}”吗？</p>
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.trash-panel {
  min-width: 0;
  padding: 18px 20px 22px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.trash-panel > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 16px;
}

.trash-panel h1,
.trash-panel p {
  margin: 0;
}

.trash-panel h1 {
  font-size: 19px;
}

.trash-panel header p {
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.trash-panel__empty {
  padding: 64px 0;
}
</style>
