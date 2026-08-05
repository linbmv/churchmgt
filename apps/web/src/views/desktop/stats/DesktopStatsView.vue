<script setup lang="ts">
import {
  MeetingType,
  type AttendanceTrendStatsDto,
  type ISODate,
  type MeetingType as MeetingTypeValue,
} from '@pacams/shared';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons-vue';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';
import {
  Button as AButton,
  Empty as AEmpty,
  Input as AInput,
  Select as ASelect,
  SelectOption as ASelectOption,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import VChart from 'vue-echarts';

import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';
import { notifyError } from '@/utils/feedback';

import {
  statsApi,
  type AttendanceStatsQuery,
  type ConsecutiveAbsenceListItem,
  type GroupAttendanceComparison,
} from './statsApi';

use([CanvasRenderer, LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent]);

interface AbsenceRow extends ConsecutiveAbsenceListItem {
  lastAttendanceAt: string | null;
}

const meetingTypeLabels: Record<MeetingTypeValue, string> = {
  [MeetingType.Sunday]: '主日聚会',
  [MeetingType.Prayer]: '祷告会',
  [MeetingType.SmallGroup]: '小组聚会',
  [MeetingType.Gospel]: '福音聚会',
  [MeetingType.Special]: '特别聚会',
};
const meetingTypeOptions = Object.values(MeetingType).map((value) => ({
  value,
  label: meetingTypeLabels[value],
}));

const router = useRouter();
const fromDate = ref(defaultRange().from);
const toDate = ref(defaultRange().to);
const typeFilter = ref<MeetingTypeValue>();
const loading = ref(false);
const trend = ref<AttendanceTrendStatsDto>({
  from: fromDate.value,
  to: toDate.value,
  points: [],
});
const groupComparison = ref<GroupAttendanceComparison>({
  from: fromDate.value,
  to: toDate.value,
  groups: [],
});
const absenceRows = ref<AbsenceRow[]>([]);
let latestRequest = 0;

const absenceColumns: TableColumnType<AbsenceRow>[] = [
  { title: '联系人', dataIndex: 'displayName', key: 'displayName', minWidth: 180 },
  {
    title: '连续缺席次数',
    dataIndex: 'consecutiveAbsences',
    key: 'consecutiveAbsences',
    width: 150,
  },
  { title: '最近出席日期', dataIndex: 'lastAttendanceAt', key: 'lastAttendanceAt', width: 170 },
  { title: '操作', key: 'actions', width: 120, fixed: 'right' },
];

function toIsoDate(value: Date): ISODate {
  return value.toISOString().slice(0, 10);
}

function defaultRange(): { from: ISODate; to: ISODate } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCMonth(from.getUTCMonth() - 3);
  return { from: toIsoDate(from), to: toIsoDate(to) };
}

function currentQuery(): AttendanceStatsQuery {
  return {
    from: fromDate.value,
    to: toDate.value,
    ...(typeFilter.value ? { type: typeFilter.value } : {}),
  };
}

async function addLastAttendance(
  people: ConsecutiveAbsenceListItem[],
  query: AttendanceStatsQuery,
): Promise<AbsenceRow[]> {
  const historyQuery: AttendanceStatsQuery = { ...query, from: '2000-01-01' };
  const histories: PromiseSettledResult<Awaited<ReturnType<typeof statsApi.personalAttendance>>>[] =
    [];

  for (let index = 0; index < people.length; index += 6) {
    const batch = people.slice(index, index + 6);
    histories.push(
      ...(await Promise.allSettled(
        batch.map((person) => statsApi.personalAttendance(person.personId, historyQuery, false)),
      )),
    );
  }

  return people.map((person, index) => {
    const result = histories[index];
    const lastAttendanceAt =
      result?.status === 'fulfilled'
        ? (result.value.history.find((item) => item.status === 'present')?.scheduledAt ?? null)
        : null;
    return { ...person, lastAttendanceAt };
  });
}

async function loadStats(): Promise<void> {
  if (fromDate.value > toDate.value) {
    notifyError('开始日期不能晚于结束日期');
    return;
  }

  const request = ++latestRequest;
  const query = currentQuery();
  loading.value = true;
  try {
    const [trendResponse, groupResponse, absenceResponse] = await Promise.all([
      statsApi.attendanceTrend(query),
      statsApi.groupComparison(query),
      statsApi.consecutiveAbsences(query, 2),
    ]);
    const nextAbsenceRows = await addLastAttendance(absenceResponse.people, query);
    if (request !== latestRequest) return;
    trend.value = trendResponse;
    groupComparison.value = groupResponse;
    absenceRows.value = nextAbsenceRows;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function resetRange(): void {
  const range = defaultRange();
  fromDate.value = range.from;
  toDate.value = range.to;
  typeFilter.value = undefined;
  void loadStats();
}

function formatWeek(value: string): string {
  const [, month = '', day = ''] = value.split('-');
  return `${month}月${day}日`;
}

function formatDate(value: string | null): string {
  if (!value) return '暂无出席记录';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

const trendOption = computed<EChartsOption>(() => ({
  animationDuration: 350,
  color: ['#177d63'],
  textStyle: { fontFamily: 'system-ui, sans-serif' },
  tooltip: {
    trigger: 'axis',
    valueFormatter: (value) => `${Number(value).toFixed(1)}%`,
  },
  grid: { top: 24, right: 24, bottom: 54, left: 56 },
  xAxis: {
    type: 'category',
    name: '周起始日',
    nameLocation: 'middle',
    nameGap: 36,
    data: trend.value.points.map((point) => formatWeek(point.date)),
    axisLabel: { interval: 0, rotate: trend.value.points.length > 8 ? 28 : 0 },
  },
  yAxis: {
    type: 'value',
    name: '出席率',
    min: 0,
    max: 100,
    axisLabel: { formatter: '{value}%' },
  },
  series: [
    {
      name: '出席率',
      type: 'line',
      smooth: true,
      symbolSize: 8,
      data: trend.value.points.map((point) => point.attendanceRate),
      areaStyle: { color: 'rgba(23, 125, 99, 0.12)' },
    },
  ],
}));

const groupOption = computed<EChartsOption>(() => ({
  animationDuration: 350,
  color: ['#3e6fa8'],
  textStyle: { fontFamily: 'system-ui, sans-serif' },
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'shadow' },
    valueFormatter: (value) => `${Number(value).toFixed(1)}%`,
  },
  grid: { top: 24, right: 24, bottom: 64, left: 56 },
  xAxis: {
    type: 'category',
    name: '分组',
    nameLocation: 'middle',
    nameGap: 46,
    data: groupComparison.value.groups.map((group) => group.groupName),
    axisLabel: { interval: 0, rotate: groupComparison.value.groups.length > 6 ? 28 : 0 },
  },
  yAxis: {
    type: 'value',
    name: '出席率',
    min: 0,
    max: 100,
    axisLabel: { formatter: '{value}%' },
  },
  series: [
    {
      name: '出席率',
      type: 'bar',
      barMaxWidth: 46,
      data: groupComparison.value.groups.map((group) => group.attendanceRate),
    },
  ],
}));

function absenceRecord(record: Record<string, unknown>): AbsenceRow {
  return record as unknown as AbsenceRow;
}

function openContact(record: Record<string, unknown>): void {
  const person = absenceRecord(record);
  void router.push({
    name: 'desktop-contact-detail',
    params: { id: person.personId },
    query: typeFilter.value ? { type: typeFilter.value } : {},
  });
}

onMounted(() => {
  void loadStats();
});
</script>

<template>
  <desktop-management-shell selected="reports" title="统计报表">
    <section class="stats-toolbar" aria-label="统计范围筛选">
      <div class="stats-toolbar__filters">
        <a-input v-model:value="fromDate" class="date-input" type="date" :max="toDate" />
        <span>至</span>
        <a-input v-model:value="toDate" class="date-input" type="date" :min="fromDate" />
        <a-select
          v-model:value="typeFilter"
          class="type-select"
          placeholder="全部聚会类型"
          allow-clear
        >
          <a-select-option
            v-for="option in meetingTypeOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </a-select-option>
        </a-select>
        <a-button type="primary" :loading="loading" @click="loadStats">
          <template #icon><search-outlined /></template>
          查询
        </a-button>
        <a-tooltip title="恢复近三个月">
          <a-button aria-label="恢复近三个月" @click="resetRange">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>
      <a-tag color="green">按周汇总</a-tag>
    </section>

    <section class="stats-charts" :aria-busy="loading">
      <article class="stats-panel">
        <header>
          <h2>出席趋势</h2>
          <span>{{ typeFilter ? meetingTypeLabels[typeFilter] : '全部聚会' }}</span>
        </header>
        <a-empty
          v-if="!loading && trend.points.length === 0"
          class="chart-empty"
          :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
          description="暂无数据"
        />
        <v-chart v-else class="stats-chart" :option="trendOption" autoresize />
      </article>

      <article class="stats-panel">
        <header>
          <h2>分组出席率对比</h2>
          <span>按出席率排序</span>
        </header>
        <a-empty
          v-if="!loading && groupComparison.groups.length === 0"
          class="chart-empty"
          :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
          description="暂无数据"
        />
        <v-chart v-else class="stats-chart" :option="groupOption" autoresize />
      </article>
    </section>

    <section class="absence-panel" aria-labelledby="absence-title">
      <header>
        <div>
          <h2 id="absence-title">连续缺席名单</h2>
          <span>连续缺席 2 次及以上</span>
        </div>
        <a-tag :color="absenceRows.length ? 'orange' : 'green'">{{ absenceRows.length }} 人</a-tag>
      </header>
      <a-empty
        v-if="!loading && absenceRows.length === 0"
        :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
        description="暂无数据"
      />
      <a-table
        v-else
        row-key="personId"
        :columns="absenceColumns"
        :data-source="absenceRows"
        :loading="loading"
        :pagination="{ pageSize: 10, showSizeChanger: true }"
        :scroll="{ x: 720 }"
        size="middle"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'displayName'">
            <a-button type="link" class="person-link" @click="openContact(record)">
              {{ absenceRecord(record).displayName }}
            </a-button>
          </template>
          <template v-else-if="column.key === 'consecutiveAbsences'">
            <a-tag color="orange">{{ absenceRecord(record).consecutiveAbsences }} 次</a-tag>
          </template>
          <template v-else-if="column.key === 'lastAttendanceAt'">
            {{ formatDate(absenceRecord(record).lastAttendanceAt) }}
          </template>
          <template v-else-if="column.key === 'actions'">
            <a-button type="link" @click="openContact(record)">查看详情</a-button>
          </template>
        </template>
      </a-table>
    </section>
  </desktop-management-shell>
</template>

<style scoped>
.stats-toolbar {
  display: flex;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.stats-toolbar__filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.date-input {
  width: 145px;
}

.type-select {
  width: 170px;
}

.stats-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 12px;
}

.stats-panel,
.absence-panel {
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.stats-panel > header,
.absence-panel > header {
  display: flex;
  min-height: 56px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--color-border);
}

.stats-panel h2,
.absence-panel h2 {
  margin: 0;
  font-size: 17px;
}

.stats-panel header span,
.absence-panel header span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.absence-panel header > div {
  display: grid;
  gap: 2px;
}

.stats-chart,
.chart-empty {
  width: 100%;
  height: 340px;
}

.chart-empty {
  display: grid;
  place-items: center;
}

.absence-panel {
  margin-top: 12px;
  padding-bottom: 12px;
}

.absence-panel :deep(.ant-table-wrapper) {
  margin: 0 12px;
}

.absence-panel > .ant-empty {
  min-height: 220px;
  padding-top: 64px;
}

.person-link {
  height: auto;
  padding: 0;
  font-weight: 700;
}

@media (max-width: 1100px) {
  .stats-charts {
    grid-template-columns: 1fr;
  }
}
</style>
