<script setup lang="ts">
import {
  MeetingType,
  type AttendanceStatus,
  type ISODate,
  type MeetingType as MeetingTypeValue,
} from '@pacams/shared';
import { ArrowLeftOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Empty as AEmpty,
  Table as ATable,
  TabPane as ATabPane,
  Tabs as ATabs,
  Tag as ATag,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import {
  statsApi,
  type PersonalAttendanceHistoryItem,
  type PersonalAttendanceStats,
} from './statsApi';

const route = useRoute();
const router = useRouter();
const loading = ref(false);
const stats = ref<PersonalAttendanceStats | null>(null);

const historyColumns: TableColumnType<PersonalAttendanceHistoryItem>[] = [
  { title: '聚会日期', dataIndex: 'scheduledAt', key: 'scheduledAt', width: 170 },
  { title: '聚会名称', dataIndex: 'meetingTitle', key: 'meetingTitle', minWidth: 260 },
  { title: '出席状态', dataIndex: 'status', key: 'status', width: 130 },
];
const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: '已出席',
  absent: '未出席',
  leave: '请假',
};
const attendanceStatusColors: Record<AttendanceStatus, string> = {
  present: 'green',
  absent: 'red',
  leave: 'gold',
};

function toIsoDate(value: Date): ISODate {
  return value.toISOString().slice(0, 10);
}

function lastThreeMonths(): { from: ISODate; to: ISODate } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCMonth(from.getUTCMonth() - 3);
  return { from: toIsoDate(from), to: toIsoDate(to) };
}

const personId = computed(() => String(route.params.id ?? ''));
const selectedType = computed<MeetingTypeValue | undefined>(() => {
  const value = Array.isArray(route.query.type) ? route.query.type[0] : route.query.type;
  return Object.values(MeetingType).find((type) => type === value);
});

async function loadAttendance(): Promise<void> {
  if (!personId.value) return;
  loading.value = true;
  try {
    stats.value = await statsApi.personalAttendance(personId.value, {
      ...lastThreeMonths(),
      ...(selectedType.value ? { type: selectedType.value } : {}),
    });
  } finally {
    loading.value = false;
  }
}

function historyRecord(record: Record<string, unknown>): PersonalAttendanceHistoryItem {
  return record as unknown as PersonalAttendanceHistoryItem;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).format(new Date(value));
}

function openMeeting(record: Record<string, unknown>): void {
  void router.push({
    name: 'desktop-meeting-detail',
    params: { id: historyRecord(record).meetingId },
  });
}

function goBack(): void {
  void router.push({ name: 'desktop-stats' });
}

onMounted(() => {
  void loadAttendance();
});
</script>

<template>
  <desktop-management-shell selected="contacts" title="联系人详情">
    <template #topbar-actions>
      <a-button @click="goBack">
        <template #icon><arrow-left-outlined /></template>
        返回统计报表
      </a-button>
    </template>

    <section class="contact-heading">
      <div>
        <span>联系人</span>
        <h1>{{ stats?.displayName || (loading ? '正在加载' : '联系人') }}</h1>
      </div>
      <a-tag color="green">近 3 个月</a-tag>
    </section>

    <a-tabs active-key="attendance" class="contact-tabs">
      <a-tab-pane key="attendance" tab="聚会光景">
        <section v-if="stats" class="attendance-summary" aria-label="近三个月出席概况">
          <article>
            <span>出席率</span>
            <strong>{{ stats.attendanceRate.toFixed(1) }}%</strong>
          </article>
          <article>
            <span>应到次数</span>
            <strong>{{ stats.rosterCount }}</strong>
          </article>
          <article>
            <span>已出席</span>
            <strong>{{ stats.presentCount }}</strong>
          </article>
          <article>
            <span>缺席</span>
            <strong>{{ stats.absentCount }}</strong>
          </article>
          <article>
            <span>请假</span>
            <strong>{{ stats.leaveCount }}</strong>
          </article>
        </section>

        <section class="attendance-history" aria-labelledby="attendance-history-title">
          <header>
            <h2 id="attendance-history-title">近 3 个月出席记录</h2>
            <span>{{ stats?.history.length ?? 0 }} 条</span>
          </header>
          <a-empty
            v-if="!loading && (!stats || stats.history.length === 0)"
            :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
            description="暂无数据"
          />
          <a-table
            v-else
            row-key="meetingId"
            :columns="historyColumns"
            :data-source="stats?.history ?? []"
            :loading="loading"
            :pagination="false"
            :scroll="{ x: 620 }"
            size="middle"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'scheduledAt'">
                {{ formatDate(historyRecord(record).scheduledAt) }}
              </template>
              <template v-else-if="column.key === 'meetingTitle'">
                <a-button type="link" class="meeting-link" @click="openMeeting(record)">
                  {{ historyRecord(record).meetingTitle }}
                </a-button>
              </template>
              <template v-else-if="column.key === 'status'">
                <a-tag :color="attendanceStatusColors[historyRecord(record).status]">
                  {{ attendanceStatusLabels[historyRecord(record).status] }}
                </a-tag>
              </template>
            </template>
          </a-table>
        </section>
      </a-tab-pane>
    </a-tabs>
  </desktop-management-shell>
</template>

<style scoped>
.contact-heading {
  display: flex;
  min-height: 82px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 18px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.contact-heading span,
.attendance-history header span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.contact-heading h1 {
  margin: 2px 0 0;
  font-size: 24px;
}

.contact-tabs {
  margin-top: 12px;
  padding: 0 16px 16px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.attendance-summary {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.attendance-summary article {
  display: grid;
  min-height: 84px;
  align-content: center;
  gap: 4px;
  padding: 10px 14px;
  border-left: 4px solid var(--color-brand);
  background: var(--color-canvas);
}

.attendance-summary span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.attendance-summary strong {
  font-size: 24px;
}

.attendance-history {
  border: 1px solid var(--color-border);
  border-radius: 6px;
}

.attendance-history > header {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  border-bottom: 1px solid var(--color-border);
}

.attendance-history h2 {
  margin: 0;
  font-size: 16px;
}

.attendance-history > .ant-empty {
  min-height: 220px;
  padding-top: 58px;
}

.meeting-link {
  height: auto;
  padding: 0;
  font-weight: 600;
}

@media (max-width: 1100px) {
  .attendance-summary {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
