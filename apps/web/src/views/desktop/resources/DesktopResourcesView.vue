<script setup lang="ts">
import type {
  MeetingListItemDto,
  ResourceCardDto,
  ResourceType,
  ResourceVisibility,
} from '@pacams/shared';
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons-vue';
import {
  Button as AButton,
  InputSearch as AInputSearch,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Table as ATable,
  TabPane as ATabPane,
  Tabs as ATabs,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType, TableProps } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import {
  formatResourceDate,
  isSafeExternalUrl,
  RESOURCE_LINK_KIND_LABELS,
  RESOURCE_TYPE_LABELS,
  RESOURCE_TYPE_OPTIONS,
  type BrokenResourceLinkListItem,
  useResourcesApi,
} from '@/composables/resources';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';
import { fetchMeetingsInRange } from '@/views/desktop/meetings/meetingAdminApi';
import { notifySuccess } from '@/utils/feedback';

import DesktopResourceFormModal from './DesktopResourceFormModal.vue';

const resourcesApi = useResourcesApi();
const rows = ref<ResourceCardDto[]>([]);
const brokenReports = ref<BrokenResourceLinkListItem[]>([]);
const meetings = ref<MeetingListItemDto[]>([]);
const loading = ref(false);
const brokenLoading = ref(false);
const activeTab = ref('resources');
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);
const searchDraft = ref('');
const searchQuery = ref('');
const typeFilter = ref<ResourceType>();
const visibilityFilter = ref<ResourceVisibility>();
const editorOpen = ref(false);
const editingResource = ref<ResourceCardDto | null>(null);
const pendingDelete = ref<ResourceCardDto | null>(null);
const deleting = ref(false);
let latestRequest = 0;

const resourceColumns: TableColumnType<ResourceCardDto>[] = [
  { title: '标题', dataIndex: 'title', key: 'title', width: 240, fixed: 'left' },
  { title: '类型', dataIndex: 'resourceType', key: 'resourceType', width: 110 },
  { title: '讲员/作者', dataIndex: 'speakerAuthor', key: 'speakerAuthor', width: 150 },
  { title: '日期', dataIndex: 'resourceDate', key: 'resourceDate', width: 120 },
  { title: '经文', dataIndex: 'scripture', key: 'scripture', width: 170 },
  { title: '标签', dataIndex: 'tags', key: 'tags', width: 200 },
  { title: '链接', dataIndex: 'links', key: 'links', minWidth: 220 },
  { title: '可见范围', dataIndex: 'visibility', key: 'visibility', width: 120 },
  { title: '关联聚会', dataIndex: 'meetingId', key: 'meetingId', width: 190 },
  { title: '状态', key: 'status', width: 105 },
  { title: '操作', key: 'actions', width: 100, fixed: 'right' },
];

const brokenColumns: TableColumnType<BrokenResourceLinkListItem>[] = [
  { title: '资源标题', dataIndex: 'resourceTitle', key: 'resourceTitle', width: 240 },
  { title: '链接形式', dataIndex: 'kind', key: 'kind', width: 120 },
  { title: '链接名称', dataIndex: 'label', key: 'label', width: 180 },
  { title: '链接地址', dataIndex: 'url', key: 'url', minWidth: 300 },
  { title: '报告时间', dataIndex: 'brokenReportedAt', key: 'brokenReportedAt', width: 180 },
  { title: '操作', key: 'actions', width: 110, fixed: 'right' },
];

const meetingNameById = computed(
  () => new Map(meetings.value.map((meeting) => [meeting.id, meeting.title])),
);
const pagination = computed(() => ({
  current: currentPage.value,
  pageSize: pageSize.value,
  total: total.value,
  showSizeChanger: true,
  pageSizeOptions: ['10', '20', '50', '100'],
  showTotal: (count: number) => `共 ${count} 项资源`,
}));

function rangeDate(yearOffset: number): string {
  const value = new Date();
  value.setUTCFullYear(value.getUTCFullYear() + yearOffset);
  return value.toISOString().slice(0, 10);
}

async function loadMeetings(): Promise<void> {
  meetings.value = await fetchMeetingsInRange({ from: rangeDate(-5), to: rangeDate(1) });
}

async function loadResources(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  try {
    const response = await resourcesApi.list({
      page: currentPage.value,
      pageSize: pageSize.value,
      ...(searchQuery.value ? { q: searchQuery.value } : {}),
      ...(typeFilter.value ? { type: typeFilter.value } : {}),
      ...(visibilityFilter.value ? { visibility: visibilityFilter.value } : {}),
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

async function loadBrokenReports(): Promise<void> {
  brokenLoading.value = true;
  try {
    brokenReports.value = await resourcesApi.listBrokenReports();
  } finally {
    brokenLoading.value = false;
  }
}

function applySearch(): void {
  searchQuery.value = searchDraft.value.trim();
  currentPage.value = 1;
  void loadResources();
}

function applyFilters(): void {
  currentPage.value = 1;
  void loadResources();
}

function resetFilters(): void {
  searchDraft.value = '';
  searchQuery.value = '';
  typeFilter.value = undefined;
  visibilityFilter.value = undefined;
  currentPage.value = 1;
  void loadResources();
}

const handleTableChange: NonNullable<TableProps<ResourceCardDto>['onChange']> = (
  nextPagination,
) => {
  currentPage.value = nextPagination.current ?? 1;
  pageSize.value = nextPagination.pageSize ?? 20;
  void loadResources();
};

function resourceRecord(record: Record<string, unknown>): ResourceCardDto {
  return record as unknown as ResourceCardDto;
}

function reportRecord(record: Record<string, unknown>): BrokenResourceLinkListItem {
  return record as unknown as BrokenResourceLinkListItem;
}

function hasBrokenLink(resource: ResourceCardDto): boolean {
  return resource.links.some((link) => Boolean(link.brokenReportedAt));
}

function rowClassName(resource: ResourceCardDto): string {
  return hasBrokenLink(resource) ? 'resource-row--broken' : '';
}

function openCreate(): void {
  editingResource.value = null;
  editorOpen.value = true;
}

function openEdit(record: Record<string, unknown>): void {
  editingResource.value = resourceRecord(record);
  editorOpen.value = true;
}

async function openBrokenReport(record: Record<string, unknown>): Promise<void> {
  const report = reportRecord(record);
  editingResource.value = await resourcesApi.get(report.resourceId);
  editorOpen.value = true;
}

function requestDelete(record: Record<string, unknown>): void {
  pendingDelete.value = resourceRecord(record);
}

async function confirmDelete(): Promise<void> {
  if (!pendingDelete.value) return;
  deleting.value = true;
  try {
    await resourcesApi.remove(pendingDelete.value.id);
    notifySuccess('资源已删除');
    pendingDelete.value = null;
    await Promise.all([loadResources(), loadBrokenReports()]);
  } finally {
    deleting.value = false;
  }
}

async function handleSaved(): Promise<void> {
  await Promise.all([loadResources(), loadBrokenReports()]);
}

function refreshAll(): void {
  void Promise.all([loadResources(), loadBrokenReports()]);
}

function formatReportTime(value: string | null): string {
  if (!value) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

onMounted(() => {
  void Promise.allSettled([loadResources(), loadBrokenReports(), loadMeetings()]);
});
</script>

<template>
  <desktop-management-shell selected="resources" title="属灵资源管理">
    <section class="resources-toolbar" aria-label="资源筛选与操作">
      <div class="resources-toolbar__filters">
        <a-input-search
          v-model:value="searchDraft"
          class="resource-search"
          placeholder="标题、讲员、经文或简介"
          enter-button="搜索"
          allow-clear
          @search="applySearch"
        />
        <a-select
          v-model:value="typeFilter"
          class="filter-select"
          placeholder="资源类型"
          allow-clear
          @change="applyFilters"
        >
          <a-select-option
            v-for="option in RESOURCE_TYPE_OPTIONS"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </a-select-option>
        </a-select>
        <a-select
          v-model:value="visibilityFilter"
          class="filter-select"
          placeholder="可见范围"
          allow-clear
          @change="applyFilters"
        >
          <a-select-option value="all">全教会可见</a-select-option>
          <a-select-option value="workers">仅同工可见</a-select-option>
        </a-select>
        <a-tooltip title="重置筛选">
          <a-button aria-label="重置筛选" @click="resetFilters">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>
      <a-space>
        <a-tooltip title="刷新资源与报告">
          <a-button aria-label="刷新资源与报告" @click="refreshAll">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
        <a-button type="primary" @click="openCreate">
          <template #icon><plus-outlined /></template>
          新建资源
        </a-button>
      </a-space>
    </section>

    <a-tabs v-model:active-key="activeTab" class="resources-tabs">
      <a-tab-pane key="resources" tab="资源列表">
        <a-table
          row-key="id"
          :columns="resourceColumns"
          :data-source="rows"
          :loading="loading"
          :pagination="pagination"
          :row-class-name="rowClassName"
          :scroll="{ x: 1680 }"
          size="middle"
          @change="handleTableChange"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'title'">
              <strong>{{ resourceRecord(record).title }}</strong>
            </template>
            <template v-else-if="column.key === 'resourceType'">
              {{ RESOURCE_TYPE_LABELS[resourceRecord(record).resourceType] }}
            </template>
            <template v-else-if="column.key === 'speakerAuthor'">
              {{ resourceRecord(record).speakerAuthor || '--' }}
            </template>
            <template v-else-if="column.key === 'resourceDate'">
              {{ formatResourceDate(resourceRecord(record).resourceDate) }}
            </template>
            <template v-else-if="column.key === 'scripture'">
              {{ resourceRecord(record).scripture || '--' }}
            </template>
            <template v-else-if="column.key === 'tags'">
              <a-space v-if="resourceRecord(record).tags.length" :size="[4, 4]" wrap>
                <a-tag v-for="tag in resourceRecord(record).tags" :key="tag">{{ tag }}</a-tag>
              </a-space>
              <span v-else class="empty-value">--</span>
            </template>
            <template v-else-if="column.key === 'links'">
              <a-space v-if="resourceRecord(record).links.length" :size="[4, 4]" wrap>
                <a-tag
                  v-for="link in resourceRecord(record).links"
                  :key="link.id"
                  :color="link.brokenReportedAt ? 'orange' : 'blue'"
                >
                  {{ link.label || RESOURCE_LINK_KIND_LABELS[link.kind] }}
                </a-tag>
              </a-space>
              <span v-else class="empty-value">--</span>
            </template>
            <template v-else-if="column.key === 'visibility'">
              <a-tag :color="resourceRecord(record).visibility === 'all' ? 'green' : 'gold'">
                {{ resourceRecord(record).visibility === 'all' ? '全教会' : '仅同工' }}
              </a-tag>
            </template>
            <template v-else-if="column.key === 'meetingId'">
              {{ meetingNameById.get(resourceRecord(record).meetingId || '') || '--' }}
            </template>
            <template v-else-if="column.key === 'status'">
              <a-tag v-if="hasBrokenLink(resourceRecord(record))" color="orange">
                <warning-outlined /> 待处理
              </a-tag>
              <a-tag v-else color="green">正常</a-tag>
            </template>
            <template v-else-if="column.key === 'actions'">
              <a-space :size="2">
                <a-tooltip title="编辑资源">
                  <a-button type="text" aria-label="编辑资源" @click="openEdit(record)">
                    <template #icon><edit-outlined /></template>
                  </a-button>
                </a-tooltip>
                <a-tooltip title="删除资源">
                  <a-button type="text" danger aria-label="删除资源" @click="requestDelete(record)">
                    <template #icon><delete-outlined /></template>
                  </a-button>
                </a-tooltip>
              </a-space>
            </template>
          </template>
        </a-table>
      </a-tab-pane>

      <a-tab-pane key="broken" :tab="`失效报告（${brokenReports.length}）`">
        <a-table
          row-key="id"
          class="broken-reports-table"
          :columns="brokenColumns"
          :data-source="brokenReports"
          :loading="brokenLoading"
          :pagination="{ pageSize: 20, showSizeChanger: true }"
          :scroll="{ x: 1080 }"
          size="middle"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'resourceTitle'">
              <strong>{{ reportRecord(record).resourceTitle }}</strong>
            </template>
            <template v-else-if="column.key === 'kind'">
              {{ RESOURCE_LINK_KIND_LABELS[reportRecord(record).kind] }}
            </template>
            <template v-else-if="column.key === 'label'">
              {{ reportRecord(record).label || '--' }}
            </template>
            <template v-else-if="column.key === 'url'">
              <a
                v-if="isSafeExternalUrl(reportRecord(record).url)"
                class="report-url"
                :href="reportRecord(record).url"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ reportRecord(record).url }}
              </a>
              <span v-else class="empty-value">链接地址无效</span>
            </template>
            <template v-else-if="column.key === 'brokenReportedAt'">
              {{ formatReportTime(reportRecord(record).brokenReportedAt) }}
            </template>
            <template v-else-if="column.key === 'actions'">
              <a-button type="link" @click="openBrokenReport(record)">编辑处理</a-button>
            </template>
          </template>
        </a-table>
      </a-tab-pane>
    </a-tabs>

    <desktop-resource-form-modal
      :open="editorOpen"
      :resource="editingResource"
      :meetings="meetings"
      @close="editorOpen = false"
      @saved="handleSaved"
    />

    <a-modal
      :open="Boolean(pendingDelete)"
      title="确认删除资源"
      ok-text="删除"
      cancel-text="取消"
      :confirm-loading="deleting"
      :ok-button-props="{ danger: true }"
      :mask-closable="false"
      @ok="confirmDelete"
      @cancel="pendingDelete = null"
    >
      确定删除“{{ pendingDelete?.title }}”吗？
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.resources-toolbar {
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

.resources-toolbar__filters {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.resource-search {
  width: 310px;
}

.filter-select {
  width: 140px;
}

.resources-tabs {
  margin-top: 12px;
  padding: 0 14px 14px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.empty-value {
  color: var(--color-text-secondary);
}

.report-url {
  display: block;
  max-width: 480px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resources-tabs :deep(.resource-row--broken > td),
.broken-reports-table :deep(tbody tr > td) {
  background: #fff8e8;
}

.resources-tabs :deep(.resource-row--broken:hover > td),
.broken-reports-table :deep(tbody tr:hover > td) {
  background: #fff1cc !important;
}
</style>
