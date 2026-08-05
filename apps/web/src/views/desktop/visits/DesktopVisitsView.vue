<script setup lang="ts">
import type {
  ContactListResponseDto,
  VisitDto,
  VisitFollowUpListItemDto,
  VisitWorkerDto,
} from '@pacams/shared';
import { PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Descriptions as ADescriptions,
  DescriptionsItem as ADescriptionsItem,
  Drawer as ADrawer,
  Empty as AEmpty,
  Input as AInput,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Table as ATable,
  TabPane as ATabPane,
  Tabs as ATabs,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import { useContactsApi } from '@/composables/contacts';
import {
  formatVisitDate,
  joinVisitNames,
  toLocalIsoDate,
  useVisitsApi,
  VISIT_TAG_OPTIONS,
} from '@/composables/visits';
import { useAuthStore } from '@/stores/auth';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import DesktopVisitFormModal from './DesktopVisitFormModal.vue';

type ContactRecord = ContactListResponseDto['items'][number];
type FollowUpFilter = 'all' | 'pending' | 'overdue' | 'none';

interface FollowUpLane {
  key: 'overdue' | 'today' | 'upcoming';
  title: string;
  items: VisitFollowUpListItemDto[];
}

const authStore = useAuthStore();
const contactsApi = useContactsApi();
const visitsApi = useVisitsApi();
const visits = ref<VisitDto[]>([]);
const followUps = ref<VisitFollowUpListItemDto[]>([]);
const contacts = ref<ContactRecord[]>([]);
const loading = ref(false);
const activeTab = ref('records');
const fromDate = ref('');
const toDate = ref('');
const subjectFilter = ref<string>();
const workerFilter = ref<string>();
const tagFilter = ref<string>();
const followUpFilter = ref<FollowUpFilter>('all');
const selectedVisit = ref<VisitDto | null>(null);
const drawerOpen = ref(false);
const formOpen = ref(false);
const defaultSubjectIds = ref<string[]>([]);
let latestRequest = 0;

const contactOptions = computed(() =>
  [...contacts.value].sort((left, right) =>
    left.displayName.localeCompare(right.displayName, 'zh-CN'),
  ),
);
const workerOptions = computed<VisitWorkerDto[]>(() => {
  const currentWorker = authStore.user
    ? [{ userId: authStore.user.id, displayName: authStore.user.displayName }]
    : [];
  return [
    ...new Map(
      [...currentWorker, ...visits.value.flatMap((visit) => visit.workers)].map((worker) => [
        worker.userId,
        worker,
      ]),
    ).values(),
  ].sort((left, right) => left.displayName.localeCompare(right.displayName, 'zh-CN'));
});
const tagOptions = computed(() => [
  ...new Set([...VISIT_TAG_OPTIONS, ...visits.value.flatMap((visit) => visit.tags)]),
]);
const followUpByVisitId = computed(
  () => new Map(followUps.value.map((item) => [item.visitId, item])),
);
const filteredVisits = computed(() =>
  visits.value.filter((visit) => {
    if (
      subjectFilter.value &&
      !visit.subjects.some(({ personId }) => personId === subjectFilter.value)
    ) {
      return false;
    }
    if (workerFilter.value && !visit.workers.some(({ userId }) => userId === workerFilter.value)) {
      return false;
    }
    if (tagFilter.value && !visit.tags.includes(tagFilter.value)) return false;

    const followUp = followUpByVisitId.value.get(visit.id);
    if (followUpFilter.value === 'pending' && !followUp) return false;
    if (followUpFilter.value === 'overdue' && !followUp?.isOverdue) return false;
    if (followUpFilter.value === 'none' && followUp) return false;
    return true;
  }),
);
const today = computed(() => toLocalIsoDate());
const followUpLanes = computed<FollowUpLane[]>(() => [
  {
    key: 'overdue',
    title: '已逾期',
    items: followUps.value.filter(({ isOverdue }) => isOverdue),
  },
  {
    key: 'today',
    title: '今日跟进',
    items: followUps.value.filter(
      ({ followUpAt, isOverdue }) => !isOverdue && followUpAt === today.value,
    ),
  },
  {
    key: 'upcoming',
    title: '后续跟进',
    items: followUps.value.filter(
      ({ followUpAt, isOverdue }) => !isOverdue && followUpAt !== today.value,
    ),
  },
]);

const columns: TableColumnType<VisitDto>[] = [
  {
    title: '探访日期',
    key: 'occurredAt',
    width: 130,
    sorter: (a, b) => a.occurredAt.localeCompare(b.occurredAt),
  },
  { title: '被探访人', key: 'subjects', width: 180 },
  { title: '探访人', key: 'workers', width: 160 },
  { title: '标签', key: 'tags', minWidth: 220 },
  { title: '跟进状态', key: 'followUp', width: 130 },
  { title: '探访摘要', key: 'summary', minWidth: 260, ellipsis: true },
];

async function loadVisits(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  try {
    const [visitRows, followUpRows] = await Promise.all([
      visitsApi.list({
        ...(fromDate.value ? { from: fromDate.value } : {}),
        ...(toDate.value ? { to: toDate.value } : {}),
      }),
      visitsApi.followUps(),
    ]);
    if (request !== latestRequest) return;
    visits.value = visitRows;
    followUps.value = followUpRows;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

async function loadContacts(): Promise<void> {
  contacts.value = (await contactsApi.listAll({}, 500)).items;
}

onMounted(() => {
  void Promise.allSettled([loadVisits(), loadContacts()]);
});

function applyDateFilter(): void {
  void loadVisits();
}

function resetFilters(): void {
  fromDate.value = '';
  toDate.value = '';
  subjectFilter.value = undefined;
  workerFilter.value = undefined;
  tagFilter.value = undefined;
  followUpFilter.value = 'all';
  void loadVisits();
}

function visitRecord(record: Record<string, unknown>): VisitDto {
  return record as unknown as VisitDto;
}

function followUpStatus(visit: VisitDto): { text: string; color: string } {
  const item = followUpByVisitId.value.get(visit.id);
  if (!item) return { text: '无需跟进', color: 'default' };
  if (item.isOverdue) return { text: '已逾期', color: 'red' };
  if (!item.followUpAt) return { text: '待安排', color: 'orange' };
  if (item.followUpAt === today.value) return { text: '今日跟进', color: 'gold' };
  return { text: '待跟进', color: 'blue' };
}

function openDrawer(record: Record<string, unknown>): void {
  selectedVisit.value = visitRecord(record);
  drawerOpen.value = true;
}

function customRow(record: Record<string, unknown>): Record<string, unknown> {
  return {
    onClick: () => openDrawer(record),
    style: { cursor: 'pointer' },
  };
}

function openCreate(subjectIds: string[] = []): void {
  defaultSubjectIds.value = [...subjectIds];
  formOpen.value = true;
}

async function handleSaved(): Promise<void> {
  await loadVisits();
}

function followUpDateText(item: VisitFollowUpListItemDto): string {
  return item.followUpAt ? formatVisitDate(item.followUpAt) : '日期待定';
}
</script>

<template>
  <desktop-management-shell selected="visits" title="探访管理">
    <section class="visits-toolbar" aria-label="探访记录筛选与操作">
      <div class="visits-toolbar__filters">
        <a-input
          v-model:value="fromDate"
          class="date-input"
          type="date"
          aria-label="探访开始日期"
          :max="toDate || undefined"
        />
        <span>至</span>
        <a-input
          v-model:value="toDate"
          class="date-input"
          type="date"
          aria-label="探访结束日期"
          :min="fromDate || undefined"
        />
        <a-select
          v-model:value="subjectFilter"
          class="filter-select filter-select--person"
          placeholder="被探访人"
          allow-clear
          show-search
          option-filter-prop="label"
        >
          <a-select-option
            v-for="contact in contactOptions"
            :key="contact.id"
            :value="contact.id"
            :label="contact.displayName"
          >
            {{ contact.displayName }}
          </a-select-option>
        </a-select>
        <a-select
          v-model:value="workerFilter"
          class="filter-select"
          placeholder="探访人"
          allow-clear
          show-search
          option-filter-prop="label"
        >
          <a-select-option
            v-for="worker in workerOptions"
            :key="worker.userId"
            :value="worker.userId"
            :label="worker.displayName"
          >
            {{ worker.displayName }}
          </a-select-option>
        </a-select>
        <a-select v-model:value="tagFilter" class="filter-select" placeholder="标签" allow-clear>
          <a-select-option v-for="tag in tagOptions" :key="tag" :value="tag">{{
            tag
          }}</a-select-option>
        </a-select>
        <a-select v-model:value="followUpFilter" class="filter-select" aria-label="跟进状态">
          <a-select-option value="all">全部状态</a-select-option>
          <a-select-option value="pending">待跟进</a-select-option>
          <a-select-option value="overdue">已逾期</a-select-option>
          <a-select-option value="none">无需跟进</a-select-option>
        </a-select>
        <a-button type="primary" @click="applyDateFilter">
          <template #icon><search-outlined /></template>
          查询
        </a-button>
        <a-tooltip title="重置筛选">
          <a-button aria-label="重置筛选" @click="resetFilters">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>
      <a-button type="primary" @click="openCreate()">
        <template #icon><plus-outlined /></template>
        新建记录
      </a-button>
    </section>

    <a-tabs v-model:active-key="activeTab" class="visits-tabs">
      <a-tab-pane key="records" tab="探访记录">
        <section class="visits-table" aria-label="探访记录列表">
          <a-table
            row-key="id"
            :columns="columns"
            :data-source="filteredVisits"
            :loading="loading"
            :custom-row="customRow"
            :pagination="{
              pageSize: 20,
              showSizeChanger: true,
              pageSizeOptions: ['10', '20', '50'],
              showTotal: (count: number) => `共 ${count} 条探访记录`,
            }"
            :scroll="{ x: 1080 }"
            size="middle"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'occurredAt'">
                {{ formatVisitDate(visitRecord(record).occurredAt) }}
              </template>
              <template v-else-if="column.key === 'subjects'">
                <strong>{{ joinVisitNames(visitRecord(record).subjects) }}</strong>
              </template>
              <template v-else-if="column.key === 'workers'">
                {{ joinVisitNames(visitRecord(record).workers) }}
              </template>
              <template v-else-if="column.key === 'tags'">
                <a-space v-if="visitRecord(record).tags.length" :size="[4, 4]" wrap>
                  <a-tag v-for="tag in visitRecord(record).tags" :key="tag">{{ tag }}</a-tag>
                </a-space>
                <span v-else class="empty-value">--</span>
              </template>
              <template v-else-if="column.key === 'followUp'">
                <a-tag :color="followUpStatus(visitRecord(record)).color">
                  {{ followUpStatus(visitRecord(record)).text }}
                </a-tag>
              </template>
              <template v-else-if="column.key === 'summary'">
                {{ visitRecord(record).summary }}
              </template>
            </template>
          </a-table>
        </section>
      </a-tab-pane>

      <a-tab-pane key="follow-ups" :tab="`待跟进看板（${followUps.length}）`">
        <section class="follow-up-board" aria-label="待跟进看板">
          <div
            v-for="lane in followUpLanes"
            :key="lane.key"
            class="follow-up-lane"
            :class="`follow-up-lane--${lane.key}`"
          >
            <header>
              <h2>{{ lane.title }}</h2>
              <span>{{ lane.items.length }}</span>
            </header>
            <a-empty
              v-if="lane.items.length === 0"
              :image="AEmpty.PRESENTED_IMAGE_SIMPLE"
              description="暂无事项"
            />
            <div v-else class="follow-up-lane__items">
              <article v-for="item in lane.items" :key="item.visitId" class="follow-up-card">
                <header>
                  <strong>{{ joinVisitNames(item.subjects) }}</strong>
                  <span>{{ followUpDateText(item) }}</span>
                </header>
                <p>{{ item.followUpNote }}</p>
                <small>上次探访：{{ item.summary }}</small>
                <a-button
                  block
                  size="small"
                  type="primary"
                  ghost
                  @click="openCreate(item.subjects.map(({ personId }) => personId))"
                >
                  记录跟进
                </a-button>
              </article>
            </div>
          </div>
        </section>
      </a-tab-pane>
    </a-tabs>

    <a-drawer
      :open="drawerOpen"
      :title="
        selectedVisit ? `探访详情 · ${formatVisitDate(selectedVisit.occurredAt)}` : '探访详情'
      "
      :width="580"
      @close="drawerOpen = false"
    >
      <template v-if="selectedVisit">
        <a-descriptions :column="1" bordered size="small">
          <a-descriptions-item label="被探访人">
            {{ joinVisitNames(selectedVisit.subjects) }}
          </a-descriptions-item>
          <a-descriptions-item label="同行探访人">
            {{ joinVisitNames(selectedVisit.workers) }}
          </a-descriptions-item>
          <a-descriptions-item label="探访日期">
            {{ formatVisitDate(selectedVisit.occurredAt) }}
          </a-descriptions-item>
          <a-descriptions-item label="标签">
            <a-space v-if="selectedVisit.tags.length" :size="[4, 4]" wrap>
              <a-tag v-for="tag in selectedVisit.tags" :key="tag">{{ tag }}</a-tag>
            </a-space>
            <span v-else>--</span>
          </a-descriptions-item>
          <a-descriptions-item label="跟进日期">
            {{ selectedVisit.followUpAt ? formatVisitDate(selectedVisit.followUpAt) : '无需跟进' }}
          </a-descriptions-item>
        </a-descriptions>
        <section class="drawer-summary">
          <h3>探访内容</h3>
          <p>{{ selectedVisit.summary }}</p>
        </section>
        <section v-if="selectedVisit.followUpNote" class="drawer-follow-up">
          <h3>跟进事项</h3>
          <p>{{ selectedVisit.followUpNote }}</p>
        </section>
      </template>
    </a-drawer>

    <desktop-visit-form-modal
      :open="formOpen"
      :contacts="contacts"
      :workers="workerOptions"
      :default-subject-ids="defaultSubjectIds"
      @close="formOpen = false"
      @saved="handleSaved"
    />
  </desktop-management-shell>
</template>

<style scoped>
.visits-toolbar {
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

.visits-toolbar__filters {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.date-input {
  width: 145px;
}

.filter-select {
  width: 132px;
}

.filter-select--person {
  width: 148px;
}

.visits-tabs {
  margin-top: 12px;
  padding: 0 14px 14px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.visits-table {
  overflow: hidden;
}

.empty-value {
  color: var(--color-text-secondary);
}

.follow-up-board {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  min-height: 520px;
}

.follow-up-lane {
  min-width: 0;
  padding: 0 10px 12px;
  border: 1px solid var(--color-border);
  border-top: 4px solid #5b8def;
  border-radius: 6px;
  background: var(--color-canvas);
}

.follow-up-lane--overdue {
  border-top-color: var(--color-danger);
}

.follow-up-lane--today {
  border-top-color: var(--color-accent);
}

.follow-up-lane > header {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.follow-up-lane h2 {
  margin: 0;
  font-size: 16px;
}

.follow-up-lane > header span {
  display: grid;
  min-width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #e5e9e7;
  font-weight: 600;
  place-items: center;
}

.follow-up-lane__items {
  display: grid;
  gap: 9px;
}

.follow-up-card {
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.follow-up-card > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.follow-up-card > header span {
  color: var(--color-text-secondary);
  font-size: 12px;
  text-align: right;
}

.follow-up-card p {
  margin: 9px 0 5px;
  line-height: 1.55;
}

.follow-up-card small {
  display: -webkit-box;
  overflow: hidden;
  color: var(--color-text-secondary);
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.follow-up-card :deep(.ant-btn) {
  margin-top: 10px;
}

.drawer-summary,
.drawer-follow-up {
  margin-top: 18px;
}

.drawer-summary h3,
.drawer-follow-up h3 {
  margin: 0 0 7px;
  font-size: 16px;
}

.drawer-summary p,
.drawer-follow-up p {
  margin: 0;
  line-height: 1.75;
  white-space: pre-wrap;
}

.drawer-follow-up {
  padding: 12px 14px;
  border-left: 4px solid var(--color-accent);
  border-radius: 6px;
  background: #fff8ea;
}
</style>
