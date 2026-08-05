<script setup lang="ts">
import type { GroupTreeNodeDto, UUID } from '@pacams/shared';
import { EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Space as ASpace,
  Switch as ASwitch,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import { meetingsApi, meetingTypeLabels } from '@/composables/meetings';
import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import MeetingsNav from './MeetingsNav.vue';
import SeriesEditorModal from './SeriesEditorModal.vue';
import { weekdayLabels } from './meetingFormat';
import { listSeries, updateSeries, type MeetingSeriesRecord } from './meetingAdminApi';

const rows = ref<MeetingSeriesRecord[]>([]);
const loading = ref(false);
const groups = ref<GroupTreeNodeDto[]>([]);
const editorOpen = ref(false);
const editingSeries = ref<MeetingSeriesRecord | null>(null);
const togglingIds = ref<Set<UUID>>(new Set());

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupNameById = computed(
  () => new Map(flattenGroups(groups.value).map((group) => [group.id, group.name])),
);

async function loadSeries(): Promise<void> {
  loading.value = true;
  try {
    rows.value = await listSeries();
  } finally {
    loading.value = false;
  }
}

async function loadGroups(): Promise<void> {
  groups.value = await meetingsApi.listGroups();
}

onMounted(() => {
  void Promise.allSettled([loadSeries(), loadGroups()]);
});

function recurrenceText(series: MeetingSeriesRecord): string {
  const { freq, day, time } = series.recurrence;
  if (freq === 'monthly') return `每月 ${day} 日 ${time}`;
  const weekday = weekdayLabels[day] ?? `星期${day}`;
  return `${freq === 'biweekly' ? '每两周' : '每周'}${weekday.replace('星期', '周')} ${time}`;
}

function targetGroupNames(series: MeetingSeriesRecord): string[] {
  return series.targetGroupIds
    .map((id) => groupNameById.value.get(id))
    .filter((name): name is string => Boolean(name));
}

function openCreate(): void {
  editingSeries.value = null;
  editorOpen.value = true;
}

function openEdit(record: Record<string, unknown>): void {
  editingSeries.value = record as unknown as MeetingSeriesRecord;
  editorOpen.value = true;
}

function seriesRecord(record: Record<string, unknown>): MeetingSeriesRecord {
  return record as unknown as MeetingSeriesRecord;
}

async function toggleActive(record: Record<string, unknown>, active: boolean): Promise<void> {
  const series = seriesRecord(record);
  togglingIds.value = new Set([...togglingIds.value, series.id]);
  try {
    await updateSeries(series.id, { active, syncFutureMeetings: true });
    notifySuccess(active ? '系列已启用，未来场次已生成' : '系列已停用，未来场次已移除');
    await loadSeries();
  } finally {
    const next = new Set(togglingIds.value);
    next.delete(series.id);
    togglingIds.value = next;
  }
}

const columns: TableColumnType<MeetingSeriesRecord>[] = [
  { title: '系列名称', key: 'name', minWidth: 180 },
  { title: '类型', key: 'meetingType', width: 110 },
  { title: '重复规则', key: 'recurrence', width: 190 },
  { title: '地点', key: 'location', width: 150 },
  { title: '目标分组', key: 'targetGroups', minWidth: 200 },
  { title: '状态', key: 'active', width: 110 },
  { title: '操作', key: 'actions', width: 90 },
];
</script>

<template>
  <desktop-management-shell selected="meetings" title="聚会管理">
    <meetings-nav active="series" />

    <section class="series-toolbar" aria-label="系列操作">
      <p class="series-toolbar__hint">
        例常聚会系列会自动生成未来 8 周的场次，修改规则可选择同步未来场次
      </p>
      <a-space>
        <a-tooltip title="刷新列表">
          <a-button aria-label="刷新列表" @click="loadSeries">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
        <a-button type="primary" @click="openCreate">
          <template #icon><plus-outlined /></template>
          新建系列
        </a-button>
      </a-space>
    </section>

    <section class="series-table" aria-label="聚会系列列表">
      <a-table
        row-key="id"
        :columns="columns"
        :data-source="rows"
        :loading="loading"
        :pagination="false"
        :scroll="{ x: 960 }"
        size="middle"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'name'">
            <a-button type="link" class="name-button" @click="openEdit(record)">
              {{ seriesRecord(record).name }}
            </a-button>
          </template>
          <template v-else-if="column.key === 'meetingType'">
            <a-tag>{{ meetingTypeLabels[seriesRecord(record).meetingType] }}</a-tag>
          </template>
          <template v-else-if="column.key === 'recurrence'">
            {{ recurrenceText(seriesRecord(record)) }}
          </template>
          <template v-else-if="column.key === 'location'">
            {{ seriesRecord(record).location || '--' }}
          </template>
          <template v-else-if="column.key === 'targetGroups'">
            <a-space v-if="targetGroupNames(seriesRecord(record)).length" :size="[4, 4]" wrap>
              <a-tag v-for="name in targetGroupNames(seriesRecord(record))" :key="name">
                {{ name }}
              </a-tag>
            </a-space>
            <a-tag v-else color="green">全体人员</a-tag>
          </template>
          <template v-else-if="column.key === 'active'">
            <a-switch
              :checked="seriesRecord(record).active"
              :loading="togglingIds.has(seriesRecord(record).id)"
              checked-children="启用"
              un-checked-children="停用"
              @change="(checked: unknown) => toggleActive(record, Boolean(checked))"
            />
          </template>
          <template v-else-if="column.key === 'actions'">
            <a-tooltip title="编辑系列">
              <a-button type="text" aria-label="编辑系列" @click="openEdit(record)">
                <template #icon><edit-outlined /></template>
              </a-button>
            </a-tooltip>
          </template>
        </template>
      </a-table>
    </section>

    <series-editor-modal
      :open="editorOpen"
      :series="editingSeries"
      :groups="groups"
      @close="editorOpen = false"
      @saved="loadSeries"
    />
  </desktop-management-shell>
</template>

<style scoped>
.series-toolbar {
  display: flex;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px 6px 0 0;
  background: var(--color-surface);
}

.series-toolbar__hint {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.series-table {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-top: 0;
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
}

.series-table :deep(.ant-table-wrapper),
.series-table :deep(.ant-table) {
  border-radius: 0;
}

.name-button {
  height: auto;
  padding: 0;
  font-weight: 600;
}
</style>
