<script setup lang="ts">
import type { AuditEvent } from '@pacams/shared';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Empty as AEmpty,
  Input as AInput,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType, TableProps } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { useAuthStore } from '@/stores/auth';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import SystemNav from './SystemNav.vue';
import { auditApi } from './systemApi';

const actionLabels: Record<string, string> = {
  'contact.reveal': '查看敏感字段',
  'contacts.export': '导出联系人',
  'attendance.proxy_checkin': '代为签到',
};
const actionEntities: Record<string, string> = {
  'contact.reveal': 'contact',
  'contacts.export': 'contacts',
  'attendance.proxy_checkin': 'attendance',
};
const entityLabels: Record<string, string> = {
  contact: '联系人',
  contacts: '联系人',
  attendance: '签到记录',
};
const fieldLabels: Record<string, string> = {
  phone: '电话',
  birthDate: '生日',
  email: '电子邮箱',
  address: '地址',
  addressDetail: '详细地址',
};
const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const router = useRouter();
const authStore = useAuthStore();
const isSuperAdmin = computed(() => authStore.user?.roles.includes('super_admin') ?? false);
const events = ref<AuditEvent[]>([]);
const loading = ref(false);
const actionFilter = ref<string>();
const actorFilter = ref('');
const fromDate = ref('');
const toDate = ref('');
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);

const actionOptions = computed(() => [
  ...new Set([...Object.keys(actionLabels), ...events.value.map((event) => event.action)]),
]);
const visibleEvents = computed(() =>
  actionFilter.value
    ? events.value.filter((event) => event.action === actionFilter.value)
    : events.value,
);

const columns: TableColumnType<AuditEvent>[] = [
  { title: '时间', key: 'createdAt', width: 190 },
  { title: '操作人', key: 'actor', width: 250 },
  { title: '动作', key: 'action', width: 180 },
  { title: '对象', key: 'entity', minWidth: 220 },
  { title: '字段', key: 'field', width: 130 },
];

function auditRecord(record: Record<string, unknown>): AuditEvent {
  return record as unknown as AuditEvent;
}

function entityForSelectedAction(): string | undefined {
  if (!actionFilter.value) return undefined;
  return (
    actionEntities[actionFilter.value] ??
    events.value.find((event) => event.action === actionFilter.value)?.entity
  );
}

async function loadEvents(): Promise<void> {
  if (!isSuperAdmin.value) return;
  loading.value = true;
  try {
    const selectedEntity = entityForSelectedAction();
    const response = await auditApi.list({
      page: currentPage.value,
      pageSize: pageSize.value,
      ...(actorFilter.value.trim() ? { actor: actorFilter.value.trim() } : {}),
      ...(fromDate.value ? { from: fromDate.value } : {}),
      ...(toDate.value ? { to: toDate.value } : {}),
      ...(selectedEntity ? { entity: selectedEntity } : {}),
    });
    events.value = response.items;
    currentPage.value = response.page;
    pageSize.value = response.pageSize;
    total.value = response.total;
  } finally {
    loading.value = false;
  }
}

function applyFilters(): void {
  currentPage.value = 1;
  void loadEvents();
}

function resetFilters(): void {
  actionFilter.value = undefined;
  actorFilter.value = '';
  fromDate.value = '';
  toDate.value = '';
  currentPage.value = 1;
  void loadEvents();
}

const handleTableChange: NonNullable<TableProps<AuditEvent>['onChange']> = (pagination) => {
  currentPage.value = pagination.current ?? 1;
  pageSize.value = pagination.pageSize ?? 20;
  void loadEvents();
};

function actionLabel(action: string): string {
  return actionLabels[action] ?? action;
}

function entityLabel(event: AuditEvent): string {
  return `${entityLabels[event.entity] ?? event.entity} · ${event.entityId}`;
}

function fieldLabel(field: string | null): string {
  if (!field) return '--';
  return fieldLabels[field] ?? field;
}

function isSensitiveReveal(event: AuditEvent): boolean {
  return event.action.includes('reveal');
}

function rowClassName(record: AuditEvent): string {
  return isSensitiveReveal(record) ? 'audit-row--sensitive' : '';
}

onMounted(() => {
  if (!isSuperAdmin.value) {
    void router.replace({ name: 'desktop-system-trash' });
    return;
  }
  void loadEvents();
});
</script>

<template>
  <desktop-management-shell v-if="isSuperAdmin" selected="system" title="系统管理">
    <system-nav active="audit" />

    <section class="audit-panel" aria-labelledby="audit-title">
      <header class="audit-panel__heading">
        <div>
          <h1 id="audit-title">审计事件查询</h1>
          <p>查看敏感信息、导出和代签等重要操作记录。</p>
        </div>
        <a-tooltip title="刷新审计事件">
          <a-button :loading="loading" aria-label="刷新审计事件" @click="loadEvents">
            <template #icon><reload-outlined /></template>
            刷新
          </a-button>
        </a-tooltip>
      </header>

      <div class="audit-filters" aria-label="审计事件筛选">
        <a-select
          v-model:value="actionFilter"
          class="audit-filters__action"
          allow-clear
          placeholder="全部动作类型"
          aria-label="动作类型"
        >
          <a-select-option v-for="action in actionOptions" :key="action" :value="action">
            {{ actionLabel(action) }}
          </a-select-option>
        </a-select>
        <a-input
          v-model:value="fromDate"
          class="audit-filters__date"
          type="date"
          aria-label="开始日期"
          :max="toDate || undefined"
        />
        <span>至</span>
        <a-input
          v-model:value="toDate"
          class="audit-filters__date"
          type="date"
          aria-label="结束日期"
          :min="fromDate || undefined"
        />
        <a-input
          v-model:value="actorFilter"
          class="audit-filters__actor"
          allow-clear
          placeholder="操作人用户 ID"
          aria-label="操作人用户 ID"
          @press-enter="applyFilters"
        />
        <a-space>
          <a-button type="primary" @click="applyFilters">
            <template #icon><search-outlined /></template>
            查询
          </a-button>
          <a-button @click="resetFilters">重置</a-button>
        </a-space>
      </div>

      <a-empty
        v-if="!loading && visibleEvents.length === 0"
        class="audit-panel__empty"
        description="没有符合条件的审计事件"
      />
      <a-table
        v-else
        :columns="columns"
        :data-source="visibleEvents"
        :loading="loading"
        :pagination="{
          current: currentPage,
          pageSize,
          total,
          showSizeChanger: true,
          pageSizeOptions: ['20', '50', '100'],
          showTotal: (value: number) => `共 ${value} 条`,
        }"
        :row-class-name="rowClassName"
        row-key="id"
        :scroll="{ x: 1050 }"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'createdAt'">
            {{ dateTimeFormatter.format(new Date(auditRecord(record).createdAt)) }}
          </template>
          <template v-else-if="column.key === 'actor'">
            <code>{{ auditRecord(record).actorUserId }}</code>
          </template>
          <template v-else-if="column.key === 'action'">
            <a-space>
              <span>{{ actionLabel(auditRecord(record).action) }}</span>
              <a-tag v-if="isSensitiveReveal(auditRecord(record))" color="red">敏感查看</a-tag>
            </a-space>
          </template>
          <template v-else-if="column.key === 'entity'">
            {{ entityLabel(auditRecord(record)) }}
          </template>
          <template v-else-if="column.key === 'field'">
            {{ fieldLabel(auditRecord(record).field) }}
          </template>
        </template>
      </a-table>
    </section>
  </desktop-management-shell>
</template>

<style scoped>
.audit-panel {
  min-width: 0;
  padding: 18px 20px 22px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.audit-panel__heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 16px;
}

.audit-panel h1,
.audit-panel p {
  margin: 0;
}

.audit-panel h1 {
  font-size: 19px;
}

.audit-panel__heading p {
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.audit-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 16px;
  padding: 12px;
  border: 1px solid var(--color-border);
  background: var(--color-canvas);
}

.audit-filters__action {
  width: 180px;
}

.audit-filters__date {
  width: 150px;
}

.audit-filters__actor {
  width: 280px;
}

.audit-panel__empty {
  padding: 64px 0;
}

.audit-panel code {
  font-size: 12px;
}

.audit-panel :deep(.audit-row--sensitive > td) {
  background: #fff1f0;
}

.audit-panel :deep(.audit-row--sensitive > td:first-child) {
  box-shadow: inset 3px 0 0 var(--color-danger);
}
</style>
