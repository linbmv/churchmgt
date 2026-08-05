<script setup lang="ts">
import type {
  AttendanceMethod,
  AttendanceStatus,
  MeetingDto,
  MeetingRosterResponseDto,
  MeetingRosterRowDto,
} from '@pacams/shared';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  DownloadOutlined,
  ReloadOutlined,
} from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Descriptions as ADescriptions,
  DescriptionsItem as ADescriptionsItem,
  Modal as AModal,
  Radio as ARadio,
  RadioGroup as ARadioGroup,
  Space as ASpace,
  Spin as ASpin,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ApiError } from '@/api/client';
import {
  formatMeetingFullDateTime,
  meetingsApi,
  meetingStatusLabels,
  meetingTypeLabels,
  rosterModeLabels,
  toIsoDate,
} from '@/composables/meetings';
import { useAuthStore } from '@/stores/auth';
import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import MeetingsNav from './MeetingsNav.vue';
import {
  attendanceMethodLabels,
  attendanceStatusColors,
  attendanceStatusLabels,
  downloadCsv,
  formatDateTimeMinute,
} from './meetingFormat';
import { fetchRosterQuiet } from './meetingAdminApi';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

const meetingId = computed(() => String(route.params.id ?? ''));
const meeting = ref<MeetingDto | null>(null);
const detailLoading = ref(false);
const roster = ref<MeetingRosterResponseDto | null>(null);
const rosterLoading = ref(false);
const rosterForbidden = ref(false);

const pendingRow = ref<MeetingRosterRowDto | null>(null);
const checkInMethod = ref<AttendanceMethod>('proxy');
const checkingIn = ref(false);

const personTypeLabels: Record<string, string> = {
  member: '会友',
  gospel_friend: '福音朋友',
};

const sourceLabels: Record<MeetingRosterRowDto['source'], string> = {
  group: '名单内',
  invited: '受邀',
  walk_in: '现场登记',
};

const rows = computed(() => roster.value?.rows ?? []);

const stats = computed(() => {
  const total = rows.value.length;
  const present = rows.value.filter((row) => row.attendanceStatus === 'present').length;
  const leave = rows.value.filter((row) => row.attendanceStatus === 'leave').length;
  const absent = total - present - leave;
  const rate = total === 0 ? 0 : Math.round((present / total) * 100);
  const walkIn = rows.value.filter((row) => row.source === 'walk_in').length;
  return { total, present, leave, absent, rate, walkIn };
});

const canAdjust = computed(() => meeting.value?.status !== 'cancelled');

function effectiveStatus(row: MeetingRosterRowDto): AttendanceStatus {
  return row.attendanceStatus ?? 'absent';
}

async function loadMeeting(): Promise<void> {
  if (!meetingId.value) return;
  detailLoading.value = true;
  meeting.value = null;
  try {
    meeting.value = await meetingsApi.get(meetingId.value);
  } finally {
    detailLoading.value = false;
  }
}

async function loadRoster(): Promise<void> {
  if (!meetingId.value) return;
  rosterLoading.value = true;
  rosterForbidden.value = false;
  try {
    roster.value = await fetchRosterQuiet(meetingId.value);
  } catch (error) {
    roster.value = null;
    if (error instanceof ApiError && error.status === 403) {
      rosterForbidden.value = true;
    }
  } finally {
    rosterLoading.value = false;
  }
}

watch(
  meetingId,
  () => {
    void loadMeeting();
    void loadRoster();
  },
  { immediate: true },
);

function goBack(): void {
  void router.push({ name: 'desktop-meetings' });
}

function reload(): void {
  void loadMeeting();
  void loadRoster();
}

function requestCheckIn(record: Record<string, unknown>): void {
  pendingRow.value = record as unknown as MeetingRosterRowDto;
  checkInMethod.value = 'proxy';
}

async function confirmCheckIn(): Promise<void> {
  const row = pendingRow.value;
  if (!row || !meetingId.value) return;
  checkingIn.value = true;
  try {
    await meetingsApi.checkIn(meetingId.value, row.personId, checkInMethod.value);
    notifySuccess(`已为“${row.displayName}”补记出席`);
    pendingRow.value = null;
    await loadRoster();
  } finally {
    checkingIn.value = false;
  }
}

function operatorText(row: MeetingRosterRowDto): string {
  if (!row.recordedBy) return '--';
  if (row.recordedBy === authStore.user?.id) return '我';
  return `${row.recordedBy.slice(0, 8)}…`;
}

function exportAttendance(): void {
  const current = meeting.value;
  if (!current) return;
  const headers = ['姓名', '身份', '来源', '出席状态', '签到方式', '签到时间'];
  const dataRows = rows.value.map((row) => [
    row.displayName,
    personTypeLabels[row.personType] ?? row.personType,
    sourceLabels[row.source],
    attendanceStatusLabels[effectiveStatus(row)],
    row.attendanceMethod ? attendanceMethodLabels[row.attendanceMethod] : '--',
    formatDateTimeMinute(row.checkedInAt),
  ]);
  const date = toIsoDate(new Date(current.scheduledAt));
  downloadCsv(`出席表-${current.title}-${date}.csv`, headers, dataRows);
  notifySuccess('出席表已下载');
}

const columns: TableColumnType<MeetingRosterRowDto>[] = [
  { title: '姓名', key: 'displayName', width: 150, fixed: 'left' },
  { title: '身份', key: 'personType', width: 100 },
  { title: '来源', key: 'source', width: 100 },
  { title: '出席状态', key: 'status', width: 110 },
  { title: '签到方式', key: 'method', width: 110 },
  { title: '签到时间', key: 'checkedInAt', width: 160 },
  { title: '操作人', key: 'recordedBy', width: 110 },
  { title: '操作', key: 'actions', width: 110, fixed: 'right' },
];

function rosterRecord(record: Record<string, unknown>): MeetingRosterRowDto {
  return record as unknown as MeetingRosterRowDto;
}
</script>

<template>
  <desktop-management-shell selected="meetings" title="聚会管理">
    <template #topbar-actions>
      <a-button type="text" @click="goBack">
        <template #icon><arrow-left-outlined /></template>
        返回总览
      </a-button>
    </template>

    <meetings-nav active="overview" />

    <a-spin :spinning="detailLoading">
      <section v-if="meeting" class="meeting-info" aria-label="聚会信息">
        <header class="meeting-info__header">
          <div class="meeting-info__title">
            <h2>{{ meeting.title }}</h2>
            <a-space :size="6">
              <a-tag>{{ meetingTypeLabels[meeting.meetingType] }}</a-tag>
              <a-tag :color="meeting.status === 'cancelled' ? 'red' : 'green'">
                {{ meetingStatusLabels[meeting.status] }}
              </a-tag>
            </a-space>
          </div>
          <a-space>
            <a-tooltip title="刷新">
              <a-button aria-label="刷新" @click="reload">
                <template #icon><reload-outlined /></template>
              </a-button>
            </a-tooltip>
            <a-button :disabled="rows.length === 0" @click="exportAttendance">
              <template #icon><download-outlined /></template>
              导出出席表
            </a-button>
          </a-space>
        </header>

        <a-descriptions :column="3" size="small" bordered>
          <a-descriptions-item label="时间" :span="2">
            {{ formatMeetingFullDateTime(meeting.scheduledAt) }}
          </a-descriptions-item>
          <a-descriptions-item label="名单模式">
            {{ rosterModeLabels[meeting.rosterMode] }}
          </a-descriptions-item>
          <a-descriptions-item label="地点">{{ meeting.location || '--' }}</a-descriptions-item>
          <a-descriptions-item label="讲员">{{ meeting.speaker || '--' }}</a-descriptions-item>
          <a-descriptions-item label="经文">{{ meeting.scripture || '--' }}</a-descriptions-item>
          <a-descriptions-item label="主题" :span="3">
            {{ meeting.theme || '--' }}
          </a-descriptions-item>
        </a-descriptions>
      </section>
    </a-spin>

    <section v-if="!rosterForbidden" class="attendance-stats" aria-label="出席统计">
      <article>
        <span>应到人数</span>
        <strong>{{ stats.total }}</strong>
      </article>
      <article>
        <span>已出席</span>
        <strong class="stat-present">{{ stats.present }}</strong>
      </article>
      <article>
        <span>请假</span>
        <strong class="stat-leave">{{ stats.leave }}</strong>
      </article>
      <article>
        <span>未出席</span>
        <strong class="stat-absent">{{ stats.absent }}</strong>
      </article>
      <article>
        <span>出席率</span>
        <strong>{{ stats.rate }}%</strong>
      </article>
      <article>
        <span>现场登记</span>
        <strong>{{ stats.walkIn }}</strong>
      </article>
    </section>

    <section class="attendance-table" aria-label="出席名单">
      <a-alert
        v-if="rosterForbidden"
        type="warning"
        show-icon
        message="当前账号无权查看该场次的出席名单"
      />
      <a-table
        v-else
        row-key="personId"
        :columns="columns"
        :data-source="rows"
        :loading="rosterLoading"
        :pagination="false"
        :scroll="{ x: 960, y: 480 }"
        size="middle"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'displayName'">
            <strong>{{ rosterRecord(record).displayName }}</strong>
          </template>
          <template v-else-if="column.key === 'personType'">
            <a-tag
              :color="rosterRecord(record).personType === 'gospel_friend' ? 'orange' : 'green'"
            >
              {{ personTypeLabels[rosterRecord(record).personType] ?? '--' }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'source'">
            {{ sourceLabels[rosterRecord(record).source] }}
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="attendanceStatusColors[effectiveStatus(rosterRecord(record))]">
              {{ attendanceStatusLabels[effectiveStatus(rosterRecord(record))] }}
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
          <template v-else-if="column.key === 'recordedBy'">
            <a-tooltip v-if="rosterRecord(record).recordedBy" :title="rosterRecord(record).recordedBy">
              {{ operatorText(rosterRecord(record)) }}
            </a-tooltip>
            <span v-else>--</span>
          </template>
          <template v-else-if="column.key === 'actions'">
            <a-tooltip
              v-if="rosterRecord(record).attendanceId"
              title="已有签到记录，无法重复补签"
            >
              <a-button type="text" size="small" disabled>补签</a-button>
            </a-tooltip>
            <a-button
              v-else
              type="link"
              size="small"
              :disabled="!canAdjust"
              @click="requestCheckIn(record)"
            >
              <check-circle-outlined />
              补签出席
            </a-button>
          </template>
        </template>
      </a-table>
    </section>

    <a-modal
      :open="Boolean(pendingRow)"
      title="确认补签出席"
      ok-text="确认补签"
      cancel-text="取消"
      :confirm-loading="checkingIn"
      :ok-button-props="{ size: 'large' }"
      :cancel-button-props="{ size: 'large' }"
      :mask-closable="false"
      @ok="confirmCheckIn"
      @cancel="pendingRow = null"
    >
      <div class="checkin-confirmation">
        <strong>确定将“{{ pendingRow?.displayName }}”标记为已出席吗？</strong>
        <p>补签记录将写入审计日志，签到时间为当前时间。</p>
        <a-radio-group v-model:value="checkInMethod">
          <a-radio value="proxy">代签（由我代为签到）</a-radio>
          <a-radio value="roll_call">点名补签</a-radio>
        </a-radio-group>
      </div>
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.meeting-info {
  margin-bottom: 14px;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.meeting-info__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.meeting-info__title {
  display: flex;
  align-items: center;
  gap: 12px;
}

.meeting-info__title h2 {
  margin: 0;
  font-size: 20px;
}

.attendance-stats {
  display: grid;
  grid-template-columns: repeat(6, minmax(120px, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}

.attendance-stats article {
  display: flex;
  min-height: 76px;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 12px 16px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.attendance-stats span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.attendance-stats strong {
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}

.stat-present {
  color: var(--color-brand);
}

.stat-leave {
  color: #b58a1f;
}

.stat-absent {
  color: var(--color-danger);
}

.attendance-table {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.attendance-table :deep(.ant-table-wrapper),
.attendance-table :deep(.ant-table) {
  border-radius: 0;
}

.attendance-table > .ant-alert {
  margin: 16px;
}

.checkin-confirmation {
  padding: 16px 4px 10px;
}

.checkin-confirmation strong {
  display: block;
  color: var(--color-text);
  font-size: 20px;
  line-height: 1.5;
}

.checkin-confirmation p {
  margin: 12px 0 16px;
  color: var(--color-text-secondary);
  font-size: 15px;
  line-height: 1.6;
}
</style>
