<script setup lang="ts">
import type {
  GroupTreeNodeDto,
  MeetingListItemDto,
  MeetingRosterResponseDto,
  MeetingRosterRowDto,
  MeetingType,
  UUID,
} from '@pacams/shared';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Drawer as ADrawer,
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

import { ApiError } from '@/api/client';
import {
  formatMeetingDateTime,
  meetingsApi,
  meetingStatusLabels,
  meetingTypeLabels,
  toIsoDate,
} from '@/composables/meetings';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import MeetingsNav from './MeetingsNav.vue';
import {
  attendanceMethodLabels,
  attendanceStatusColors,
  attendanceStatusLabels,
  formatDateTimeMinute,
} from './meetingFormat';
import { fetchRosterQuiet } from './meetingAdminApi';

const router = useRouter();

const rows = ref<MeetingListItemDto[]>([]);
const loading = ref(false);
const groups = ref<GroupTreeNodeDto[]>([]);
const typeFilter = ref<MeetingType>();
const groupFilter = ref<UUID>();
const speakerDraft = ref('');
const fromDate = ref('');
const toDate = ref(toIsoDate(new Date()));
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);
let latestRequest = 0;

const drawerOpen = ref(false);
const drawerMeeting = ref<MeetingListItemDto | null>(null);
const drawerRoster = ref<MeetingRosterResponseDto | null>(null);
const drawerLoading = ref(false);
const drawerForbidden = ref(false);

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupOptions = computed(() => flattenGroups(groups.value));

async function loadHistory(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  try {
    const response = await meetingsApi.list({
      page: currentPage.value,
      pageSize: pageSize.value,
      to: toDate.value || toIsoDate(new Date()),
      ...(fromDate.value ? { from: fromDate.value } : {}),
      ...(typeFilter.value ? { type: typeFilter.value } : {}),
      ...(groupFilter.value ? { group: groupFilter.value } : {}),
      ...(speakerDraft.value.trim() ? { speaker: speakerDraft.value.trim() } : {}),
    });
    if (request !== latestRequest) return;
    rows.value = response.items;
    currentPage.value = response.pagination.page;
    pageSize.value = response.pagination.pageSize;
    total.value = response.pagination.total;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

async function loadGroups(): Promise<void> {
  groups.value = await meetingsApi.listGroups();
}

onMounted(() => {
  void Promise.allSettled([loadHistory(), loadGroups()]);
});

function applyFilters(): void {
  currentPage.value = 1;
  void loadHistory();
}

function resetFilters(): void {
  typeFilter.value = undefined;
  groupFilter.value = undefined;
  speakerDraft.value = '';
  fromDate.value = '';
  toDate.value = toIsoDate(new Date());
  currentPage.value = 1;
  void loadHistory();
}

const pagination = computed(() => ({
  current: currentPage.value,
  pageSize: pageSize.value,
  total: total.value,
  showSizeChanger: true,
  pageSizeOptions: ['10', '20', '50', '100'],
  showTotal: (count: number) => `共 ${count} 场历史聚会`,
}));

const columns: TableColumnType<MeetingListItemDto>[] = [
  { title: '时间', key: 'scheduledAt', width: 190 },
  { title: '标题', key: 'title', minWidth: 200 },
  { title: '类型', key: 'meetingType', width: 110 },
  { title: '状态', key: 'status', width: 100 },
  { title: '讲员', key: 'speaker', width: 130 },
  { title: '应到', key: 'rosterCount', width: 80, align: 'right' },
  { title: '出席人数', key: 'presentCount', width: 100, align: 'right' },
  { title: '出席率', key: 'rate', width: 90, align: 'right' },
];

const handleTableChange: NonNullable<TableProps<MeetingListItemDto>['onChange']> = (
  nextPagination,
) => {
  currentPage.value = nextPagination.current ?? 1;
  pageSize.value = nextPagination.pageSize ?? 20;
  void loadHistory();
};

function meetingRecord(record: Record<string, unknown>): MeetingListItemDto {
  return record as unknown as MeetingListItemDto;
}

function rateText(meeting: MeetingListItemDto): string {
  if (meeting.rosterCount === 0) return '--';
  return `${Math.round((meeting.presentCount / meeting.rosterCount) * 100)}%`;
}

async function openDrawer(record: Record<string, unknown>): Promise<void> {
  const meeting = meetingRecord(record);
  drawerMeeting.value = meeting;
  drawerOpen.value = true;
  drawerRoster.value = null;
  drawerForbidden.value = false;
  drawerLoading.value = true;
  try {
    drawerRoster.value = await fetchRosterQuiet(meeting.id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      drawerForbidden.value = true;
    }
  } finally {
    drawerLoading.value = false;
  }
}

function customRow(record: Record<string, unknown>): Record<string, unknown> {
  return {
    onClick: () => {
      void openDrawer(record);
    },
    style: { cursor: 'pointer' },
  };
}

const drawerRows = computed(() => drawerRoster.value?.rows ?? []);
const drawerPresent = computed(
  () => drawerRows.value.filter((row) => row.attendanceStatus === 'present').length,
);

const drawerColumns: TableColumnType<MeetingRosterRowDto>[] = [
  { title: '姓名', key: 'displayName', width: 120 },
  { title: '出席状态', key: 'status', width: 100 },
  { title: '签到方式', key: 'method', width: 100 },
  { title: '签到时间', key: 'checkedInAt', width: 150 },
];

function rosterRecord(record: Record<string, unknown>): MeetingRosterRowDto {
  return record as unknown as MeetingRosterRowDto;
}

function openDetail(): void {
  const meeting = drawerMeeting.value;
  if (!meeting) return;
  void router.push({ name: 'desktop-meeting-detail', params: { id: meeting.id } });
}
</script>

<template>
  <desktop-management-shell selected="meetings" title="聚会管理">
    <meetings-nav active="history" />

    <section class="history-toolbar" aria-label="历史聚会筛选">
      <div class="history-toolbar__filters">
        <a-select
          v-model:value="typeFilter"
          class="filter-select"
          placeholder="聚会类型"
          allow-clear
          @change="applyFilters"
        >
          <a-select-option v-for="(label, type) in meetingTypeLabels" :key="type" :value="type">
            {{ label }}
          </a-select-option>
        </a-select>
        <a-select
          v-model:value="groupFilter"
          class="filter-select filter-select--group"
          placeholder="小组"
          allow-clear
          show-search
          option-filter-prop="label"
          @change="applyFilters"
        >
          <a-select-option
            v-for="group in groupOptions"
            :key="group.id"
            :value="group.id"
            :label="group.name"
          >
            {{ group.name }}
          </a-select-option>
        </a-select>
        <a-input
          v-model:value="fromDate"
          class="date-input"
          type="date"
          aria-label="开始日期"
          @change="applyFilters"
        />
        <span class="date-separator">至</span>
        <a-input
          v-model:value="toDate"
          class="date-input"
          type="date"
          aria-label="结束日期"
          @change="applyFilters"
        />
        <a-input
          v-model:value="speakerDraft"
          class="speaker-input"
          placeholder="讲员"
          allow-clear
          @press-enter="applyFilters"
        />
        <a-button type="primary" @click="applyFilters">
          <template #icon><search-outlined /></template>
          查询
        </a-button>
        <a-tooltip title="重置筛选">
          <a-button aria-label="重置筛选" @click="resetFilters">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>
    </section>

    <section class="history-table" aria-label="历史聚会列表">
      <a-table
        row-key="id"
        :columns="columns"
        :data-source="rows"
        :loading="loading"
        :pagination="pagination"
        :custom-row="customRow"
        :scroll="{ x: 1000 }"
        size="middle"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'scheduledAt'">
            {{ formatMeetingDateTime(meetingRecord(record).scheduledAt) }}
          </template>
          <template v-else-if="column.key === 'title'">
            <strong>{{ meetingRecord(record).title }}</strong>
          </template>
          <template v-else-if="column.key === 'meetingType'">
            <a-tag>{{ meetingTypeLabels[meetingRecord(record).meetingType] }}</a-tag>
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="meetingRecord(record).status === 'cancelled' ? 'red' : 'default'">
              {{ meetingStatusLabels[meetingRecord(record).status] }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'speaker'">
            {{ meetingRecord(record).speaker || '--' }}
          </template>
          <template v-else-if="column.key === 'rosterCount'">
            <span class="counts-value">{{ meetingRecord(record).rosterCount }}</span>
          </template>
          <template v-else-if="column.key === 'presentCount'">
            <span class="counts-value counts-value--present">
              {{ meetingRecord(record).presentCount }}
            </span>
          </template>
          <template v-else-if="column.key === 'rate'">
            <span class="counts-value">{{ rateText(meetingRecord(record)) }}</span>
          </template>
        </template>
      </a-table>
    </section>

    <a-drawer
      :open="drawerOpen"
      :title="drawerMeeting ? `出席名单 · ${drawerMeeting.title}` : '出席名单'"
      :width="560"
      @close="drawerOpen = false"
    >
      <template v-if="drawerMeeting">
        <p class="drawer-meta">
          {{ formatMeetingDateTime(drawerMeeting.scheduledAt) }}
          · 应到 {{ drawerRows.length || drawerMeeting.rosterCount }} 人
          · 出席 {{ drawerRoster ? drawerPresent : drawerMeeting.presentCount }} 人
        </p>
        <a-alert
          v-if="drawerForbidden"
          type="warning"
          show-icon
          message="当前账号无权查看该场次的出席名单"
        />
        <a-table
          v-else
          row-key="personId"
          :columns="drawerColumns"
          :data-source="drawerRows"
          :loading="drawerLoading"
          :pagination="false"
          :scroll="{ y: 520 }"
          size="small"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'displayName'">
              {{ rosterRecord(record).displayName }}
            </template>
            <template v-else-if="column.key === 'status'">
              <a-tag
                :color="attendanceStatusColors[rosterRecord(record).attendanceStatus ?? 'absent']"
              >
                {{ attendanceStatusLabels[rosterRecord(record).attendanceStatus ?? 'absent'] }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'method'">
              {{
                rosterRecord(record).attendanceMethod
                  ? attendanceMethodLabels[rosterRecord(record).attendanceMethod!]
                  : '--'
              }}
            </template>
            <template v-else-if="column.key === 'checkedInAt'">
              {{ formatDateTimeMinute(rosterRecord(record).checkedInAt) }}
            </template>
          </template>
        </a-table>
        <div class="drawer-footer">
          <a-button type="primary" @click="openDetail">查看场次详情</a-button>
        </div>
      </template>
    </a-drawer>
  </desktop-management-shell>
</template>

<style scoped>
.history-toolbar {
  display: flex;
  min-height: 58px;
  align-items: center;
  gap: 16px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px 6px 0 0;
  background: var(--color-surface);
}

.history-toolbar__filters {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.filter-select {
  width: 140px;
}

.filter-select--group {
  width: 168px;
}

.date-input {
  width: 150px;
}

.date-separator {
  color: var(--color-text-secondary);
}

.speaker-input {
  width: 140px;
}

.history-table {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-top: 0;
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
}

.history-table :deep(.ant-table-wrapper),
.history-table :deep(.ant-table) {
  border-radius: 0;
}

.history-table :deep(.ant-table-pagination) {
  margin-right: 16px;
}

.counts-value {
  font-variant-numeric: tabular-nums;
}

.counts-value--present {
  color: var(--color-brand);
  font-weight: 600;
}

.drawer-meta {
  margin: 0 0 12px;
  color: var(--color-text-secondary);
}

.drawer-footer {
  margin-top: 16px;
  text-align: right;
}
</style>
