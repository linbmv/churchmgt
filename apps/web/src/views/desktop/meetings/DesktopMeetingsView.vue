<script setup lang="ts">
import type { MeetingListItemDto, MeetingType } from '@pacams/shared';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Calendar as ACalendar,
  Input as AInput,
  RadioButton as ARadioButton,
  RadioGroup as ARadioGroup,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Spin as ASpin,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType, TableProps } from 'ant-design-vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  formatMeetingDateTime,
  meetingsApi,
  meetingStatusLabels,
  meetingTypeLabels,
  toIsoDate,
} from '@/composables/meetings';
import { useMeetingsStore } from '@/stores/meetings';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import MeetingCreateModal from './MeetingCreateModal.vue';
import MeetingsNav from './MeetingsNav.vue';
import { fetchMeetingsInRange } from './meetingAdminApi';
import { toDateKey } from './meetingFormat';

type ViewMode = 'calendar' | 'list';

const statusColors: Record<MeetingListItemDto['status'], string> = {
  planned: 'blue',
  ongoing: 'green',
  done: 'default',
  cancelled: 'red',
};

const router = useRouter();
const meetingsStore = useMeetingsStore();

const viewMode = ref<ViewMode>('calendar');
const typeFilter = ref<MeetingType>();
const createOpen = ref(false);

const calendarValue = ref<string>(toIsoDate(new Date()));
const monthMeetings = ref<MeetingListItemDto[]>([]);
const monthLoading = ref(false);
let latestMonthRequest = 0;

const listRows = ref<MeetingListItemDto[]>([]);
const listLoading = ref(false);
const listFrom = ref<string>('');
const listTo = ref<string>('');
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);
let latestListRequest = 0;

const monthKey = computed(() => calendarValue.value.slice(0, 7));

const meetingsByDate = computed(() => {
  const map = new Map<string, MeetingListItemDto[]>();
  for (const meeting of monthMeetings.value) {
    const key = toDateKey(meeting.scheduledAt);
    const list = map.get(key) ?? [];
    list.push(meeting);
    map.set(key, list);
  }
  return map;
});

function monthRange(key: string): { from: string; to: string } {
  const [yearText, monthText] = key.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const lastDay = new Date(year, month, 0).getDate();
  const prefix = `${yearText}-${monthText}`;
  return { from: `${prefix}-01`, to: `${prefix}-${String(lastDay).padStart(2, '0')}` };
}

async function loadMonth(): Promise<void> {
  const request = ++latestMonthRequest;
  monthLoading.value = true;
  try {
    const range = monthRange(monthKey.value);
    const items = await fetchMeetingsInRange({
      from: range.from,
      to: range.to,
      ...(typeFilter.value ? { type: typeFilter.value } : {}),
    });
    if (request !== latestMonthRequest) return;
    monthMeetings.value = items;
  } finally {
    if (request === latestMonthRequest) monthLoading.value = false;
  }
}

async function loadList(): Promise<void> {
  const request = ++latestListRequest;
  listLoading.value = true;
  try {
    const response = await meetingsApi.list({
      page: currentPage.value,
      pageSize: pageSize.value,
      ...(listFrom.value ? { from: listFrom.value } : {}),
      ...(listTo.value ? { to: listTo.value } : {}),
      ...(typeFilter.value ? { type: typeFilter.value } : {}),
    });
    if (request !== latestListRequest) return;
    listRows.value = response.items;
    currentPage.value = response.pagination.page;
    pageSize.value = response.pagination.pageSize;
    total.value = response.pagination.total;
  } finally {
    if (request === latestListRequest) listLoading.value = false;
  }
}

function reload(): void {
  if (viewMode.value === 'calendar') {
    void loadMonth();
  } else {
    void loadList();
  }
}

watch(monthKey, () => {
  void loadMonth();
});

watch(viewMode, (mode) => {
  if (mode === 'list' && listRows.value.length === 0) {
    void loadList();
  }
});

function applyTypeFilter(): void {
  currentPage.value = 1;
  void loadMonth();
  if (viewMode.value === 'list') void loadList();
}

function resetFilters(): void {
  typeFilter.value = undefined;
  listFrom.value = '';
  listTo.value = '';
  currentPage.value = 1;
  reload();
}

onMounted(() => {
  void loadMonth();
  void meetingsStore.loadGroups();
});

function cellMeetings(current: unknown): MeetingListItemDto[] {
  return meetingsByDate.value.get(toDateKey(current)) ?? [];
}

function openDetail(meetingId: string): void {
  void router.push({ name: 'desktop-meeting-detail', params: { id: meetingId } });
}

function timeText(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const pagination = computed(() => ({
  current: currentPage.value,
  pageSize: pageSize.value,
  total: total.value,
  showSizeChanger: true,
  pageSizeOptions: ['10', '20', '50', '100'],
  showTotal: (count: number) => `共 ${count} 场聚会`,
}));

const columns: TableColumnType<MeetingListItemDto>[] = [
  { title: '时间', key: 'scheduledAt', width: 200 },
  { title: '标题', key: 'title', minWidth: 200 },
  { title: '类型', key: 'meetingType', width: 110 },
  { title: '状态', key: 'status', width: 100 },
  { title: '地点', key: 'location', width: 160 },
  { title: '应到 / 实到', key: 'counts', width: 120 },
  { title: '操作', key: 'actions', width: 90 },
];

const handleTableChange: NonNullable<TableProps<MeetingListItemDto>['onChange']> = (
  nextPagination,
) => {
  currentPage.value = nextPagination.current ?? 1;
  pageSize.value = nextPagination.pageSize ?? 20;
  void loadList();
};

function meetingRecord(record: Record<string, unknown>): MeetingListItemDto {
  return record as unknown as MeetingListItemDto;
}

function handleCreated(): void {
  reload();
}
</script>

<template>
  <desktop-management-shell selected="meetings" title="聚会管理">
    <meetings-nav active="overview" />

    <section class="meetings-toolbar" aria-label="聚会筛选与操作">
      <div class="meetings-toolbar__filters">
        <a-radio-group v-model:value="viewMode" button-style="solid">
          <a-radio-button value="calendar">月历视图</a-radio-button>
          <a-radio-button value="list">列表视图</a-radio-button>
        </a-radio-group>
        <a-select
          v-model:value="typeFilter"
          class="filter-select"
          placeholder="聚会类型"
          allow-clear
          @change="applyTypeFilter"
        >
          <a-select-option v-for="(label, type) in meetingTypeLabels" :key="type" :value="type">
            {{ label }}
          </a-select-option>
        </a-select>
        <template v-if="viewMode === 'list'">
          <a-input
            v-model:value="listFrom"
            class="date-input"
            type="date"
            aria-label="开始日期"
            @change="applyTypeFilter"
          />
          <span class="date-separator">至</span>
          <a-input
            v-model:value="listTo"
            class="date-input"
            type="date"
            aria-label="结束日期"
            @change="applyTypeFilter"
          />
        </template>
        <a-tooltip title="重置筛选">
          <a-button aria-label="重置筛选" @click="resetFilters">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>

      <a-space>
        <a-button type="primary" @click="createOpen = true">
          <template #icon><plus-outlined /></template>
          创建场次
        </a-button>
      </a-space>
    </section>

    <section v-if="viewMode === 'calendar'" class="meetings-calendar" aria-label="聚会月历">
      <a-spin :spinning="monthLoading">
        <a-calendar v-model:value="calendarValue" value-format="YYYY-MM-DD">
          <template #dateCellRender="{ current }">
            <ul class="calendar-cell">
              <li v-for="meeting in cellMeetings(current)" :key="meeting.id">
                <button
                  type="button"
                  class="calendar-meeting"
                  :class="`calendar-meeting--${meeting.status}`"
                  :title="`${meeting.title}（${meetingTypeLabels[meeting.meetingType]}）`"
                  @click.stop="openDetail(meeting.id)"
                >
                  <span class="calendar-meeting__time">{{ timeText(meeting.scheduledAt) }}</span>
                  <span class="calendar-meeting__title">{{ meeting.title }}</span>
                </button>
              </li>
            </ul>
          </template>
        </a-calendar>
      </a-spin>
    </section>

    <section v-else class="meetings-table" aria-label="聚会列表">
      <a-table
        row-key="id"
        :columns="columns"
        :data-source="listRows"
        :loading="listLoading"
        :pagination="pagination"
        :scroll="{ x: 960 }"
        size="middle"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'scheduledAt'">
            {{ formatMeetingDateTime(meetingRecord(record).scheduledAt) }}
          </template>
          <template v-else-if="column.key === 'title'">
            <a-button type="link" class="name-button" @click="openDetail(meetingRecord(record).id)">
              {{ meetingRecord(record).title }}
            </a-button>
          </template>
          <template v-else-if="column.key === 'meetingType'">
            <a-tag>{{ meetingTypeLabels[meetingRecord(record).meetingType] }}</a-tag>
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="statusColors[meetingRecord(record).status]">
              {{ meetingStatusLabels[meetingRecord(record).status] }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'location'">
            {{ meetingRecord(record).location || '--' }}
          </template>
          <template v-else-if="column.key === 'counts'">
            <span class="counts-value">
              {{ meetingRecord(record).rosterCount }} / {{ meetingRecord(record).presentCount }}
            </span>
          </template>
          <template v-else-if="column.key === 'actions'">
            <a-button type="link" size="small" @click="openDetail(meetingRecord(record).id)">
              详情
            </a-button>
          </template>
        </template>
      </a-table>
    </section>

    <meeting-create-modal
      :open="createOpen"
      :groups="meetingsStore.groups"
      @close="createOpen = false"
      @saved="handleCreated"
    />
  </desktop-management-shell>
</template>

<style scoped>
.meetings-toolbar {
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

.meetings-toolbar__filters {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.filter-select {
  width: 140px;
}

.date-input {
  width: 150px;
}

.date-separator {
  color: var(--color-text-secondary);
}

.meetings-calendar,
.meetings-table {
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--color-border);
  border-top: 0;
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
}

.meetings-calendar {
  padding: 0 16px 16px;
}

.calendar-cell {
  margin: 0;
  padding: 0;
  list-style: none;
}

.calendar-cell li + li {
  margin-top: 3px;
}

.calendar-meeting {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 6px;
  padding: 2px 6px;
  border: 0;
  border-left: 3px solid var(--color-brand);
  border-radius: 4px;
  background: rgb(23 107 82 / 8%);
  color: var(--color-text);
  font-size: 12px;
  line-height: 1.6;
  text-align: left;
  cursor: pointer;
}

.calendar-meeting:hover {
  background: rgb(23 107 82 / 16%);
}

.calendar-meeting--cancelled {
  border-left-color: var(--color-danger);
  background: rgb(207 62 62 / 8%);
  text-decoration: line-through;
}

.calendar-meeting--done {
  border-left-color: #8c8c8c;
  background: rgb(0 0 0 / 5%);
}

.calendar-meeting__time {
  flex: none;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-secondary);
}

.calendar-meeting__title {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.meetings-table :deep(.ant-table-wrapper),
.meetings-table :deep(.ant-table) {
  border-radius: 0;
}

.meetings-table :deep(.ant-table-pagination) {
  margin-right: 16px;
}

.name-button {
  height: auto;
  padding: 0;
  font-weight: 600;
}

.counts-value {
  font-variant-numeric: tabular-nums;
}
</style>
