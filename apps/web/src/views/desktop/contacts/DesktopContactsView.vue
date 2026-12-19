<script setup lang="ts">
import type {
  ContactExportRequestDto,
  ContactListResponseDto,
  GroupTreeNodeDto,
  PersonType,
} from '@pacams/shared';
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SettingOutlined,
  UploadOutlined,
} from '@ant-design/icons-vue';
import {
  Button as AButton,
  Checkbox as ACheckbox,
  InputSearch as AInputSearch,
  Modal as AModal,
  Popover as APopover,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Table as ATable,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType, TableProps } from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import { ApiError } from '@/api/client';
import { notifyError, notifySuccess } from '@/utils/feedback';

import ContactEditorDrawer from './ContactEditorDrawer.vue';
import ContactImportWizard from './ContactImportWizard.vue';
import DesktopManagementShell from './DesktopManagementShell.vue';
import {
  archiveContact,
  exportContacts,
  getGroupTree,
  listContacts,
  type ContactSortField,
  type ContactSortOrder,
  type ContactTableQuery,
} from './contactApi';

const personTypeValue = {
  Member: 'member',
  GospelFriend: 'gospel_friend',
} as const satisfies Record<string, PersonType>;

type ContactRow = ContactListResponseDto['items'][number];

interface ColumnOption {
  key: 'phone' | 'personType' | 'groups';
  label: string;
}

const columnOptions: ColumnOption[] = [
  { key: 'phone', label: '手机号' },
  { key: 'personType', label: '联系人类型' },
  { key: 'groups', label: '所属分组' },
];

const rows = ref<ContactRow[]>([]);
const loading = ref(false);
const listError = ref('');
const groups = ref<GroupTreeNodeDto[]>([]);
const groupsLoading = ref(false);
const groupError = ref('');
const currentPage = ref(1);
const pageSize = ref(20);
const total = ref(0);
const searchDraft = ref('');
const searchQuery = ref('');
const groupFilter = ref<string>();
const typeFilter = ref<PersonType>();
const sortBy = ref<ContactSortField>();
const sortOrder = ref<ContactSortOrder>();
const selectedRowKeys = ref<string[]>([]);
const visibleColumnKeys = ref<ColumnOption['key'][]>(['phone', 'personType', 'groups']);
const editorOpen = ref(false);
const editingContactId = ref<string | null>(null);
const importOpen = ref(false);
const exporting = ref(false);
const pendingDelete = ref<ContactRow | null>(null);
const deleting = ref(false);
let latestRequest = 0;
let latestGroupRequest = 0;

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupOptions = computed(() => flattenGroups(groups.value));
const groupNameById = computed(
  () => new Map(groupOptions.value.map((group) => [group.id, group.name])),
);

const pagination = computed(() => ({
  current: currentPage.value,
  pageSize: pageSize.value,
  total: total.value,
  showSizeChanger: true,
  pageSizeOptions: ['10', '20', '50', '100'],
  showTotal: (count: number) => `共 ${count} 位联系人`,
}));

function tableQuery(): ContactTableQuery {
  return {
    page: currentPage.value,
    pageSize: pageSize.value,
    ...(searchQuery.value ? { q: searchQuery.value } : {}),
    ...(groupFilter.value ? { group: groupFilter.value } : {}),
    ...(typeFilter.value ? { type: typeFilter.value } : {}),
    ...(sortBy.value ? { sortBy: sortBy.value } : {}),
    ...(sortOrder.value ? { sortOrder: sortOrder.value } : {}),
  };
}

function readErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return '登录状态已失效，请重新登录';
    if (error.status === 403) return '当前账号无权读取此数据';
    if (error.status === 400) return '查询条件有误，请调整后重试';
    if (error.status === 0) return '网络连接失败，请检查网络后重试';
    if (error.status >= 500 && error.status < 600) return '服务暂时不可用，请稍后重试';
  }
  return '加载失败，请稍后重试';
}

async function loadContacts(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  listError.value = '';
  try {
    const response = await listContacts(tableQuery(), { showError: false });
    if (request !== latestRequest) return;
    rows.value = response.items;
    currentPage.value = response.pagination.page;
    pageSize.value = response.pagination.pageSize;
    total.value = response.pagination.total;
    const visibleIds = new Set(response.items.map((item) => item.id));
    selectedRowKeys.value = selectedRowKeys.value.filter((id) => visibleIds.has(id));
  } catch (error) {
    if (request !== latestRequest) return;
    rows.value = [];
    total.value = 0;
    selectedRowKeys.value = [];
    listError.value = readErrorMessage(error);
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

async function loadGroups(): Promise<void> {
  const request = ++latestGroupRequest;
  groupsLoading.value = true;
  groupError.value = '';
  try {
    const response = await getGroupTree({ showError: false });
    if (request !== latestGroupRequest) return;
    groups.value = response;
  } catch (error) {
    if (request !== latestGroupRequest) return;
    groups.value = [];
    groupError.value = readErrorMessage(error);
  } finally {
    if (request === latestGroupRequest) groupsLoading.value = false;
  }
}

onMounted(() => {
  void Promise.allSettled([loadGroups(), loadContacts()]);
});

function sorterOrder(field: ContactSortField): 'ascend' | 'descend' | null {
  if (sortBy.value !== field) return null;
  return sortOrder.value === 'asc' ? 'ascend' : 'descend';
}

const columns = computed<TableColumnType<ContactRow>[]>(() => {
  const allColumns: TableColumnType<ContactRow>[] = [
    {
      title: '姓名',
      dataIndex: 'displayName',
      key: 'displayName',
      width: 180,
      fixed: 'left',
      sorter: true,
      sortOrder: sorterOrder('displayName'),
    },
    {
      title: '手机号',
      key: 'phone',
      width: 170,
      sorter: true,
      sortOrder: sorterOrder('primaryPhone'),
    },
    {
      title: '联系人类型',
      dataIndex: 'personType',
      key: 'personType',
      width: 130,
      sorter: true,
      sortOrder: sorterOrder('personType'),
    },
    {
      title: '所属分组',
      key: 'groups',
      minWidth: 240,
    },
    {
      title: '操作',
      key: 'actions',
      width: 106,
      fixed: 'right',
    },
  ];

  return allColumns.filter((column) => {
    const key = String(column.key);
    return (
      key === 'displayName' ||
      key === 'actions' ||
      visibleColumnKeys.value.includes(key as ColumnOption['key'])
    );
  });
});

const handleTableChange: NonNullable<TableProps<ContactRow>['onChange']> = (
  nextPagination,
  _filters,
  sorter,
) => {
  currentPage.value = nextPagination.current ?? 1;
  pageSize.value = nextPagination.pageSize ?? 20;

  const activeSorter = Array.isArray(sorter) ? sorter[0] : sorter;
  const columnKey = String(activeSorter?.columnKey ?? '');
  const sortFieldByColumn: Record<string, ContactSortField> = {
    displayName: 'displayName',
    phone: 'primaryPhone',
    personType: 'personType',
  };
  if (activeSorter?.order && sortFieldByColumn[columnKey]) {
    sortBy.value = sortFieldByColumn[columnKey];
    sortOrder.value = activeSorter.order === 'ascend' ? 'asc' : 'desc';
  } else {
    sortBy.value = undefined;
    sortOrder.value = undefined;
  }
  void loadContacts();
};

function applySearch(): void {
  searchQuery.value = searchDraft.value.trim();
  currentPage.value = 1;
  selectedRowKeys.value = [];
  void loadContacts();
}

function applyFilters(): void {
  currentPage.value = 1;
  selectedRowKeys.value = [];
  void loadContacts();
}

function resetFilters(): void {
  searchDraft.value = '';
  searchQuery.value = '';
  groupFilter.value = undefined;
  typeFilter.value = undefined;
  sortBy.value = undefined;
  sortOrder.value = undefined;
  currentPage.value = 1;
  selectedRowKeys.value = [];
  void loadContacts();
}

function toggleColumn(key: ColumnOption['key']): void {
  visibleColumnKeys.value = visibleColumnKeys.value.includes(key)
    ? visibleColumnKeys.value.filter((item) => item !== key)
    : [...visibleColumnKeys.value, key];
}

function handleSelectionChange(keys: Array<string | number>): void {
  selectedRowKeys.value = keys.map(String);
}

function contactRecord(record: Record<string, unknown>): ContactRow {
  return record as unknown as ContactRow;
}

function phoneText(record: Record<string, unknown>): string {
  const contact = contactRecord(record);
  const phone = 'primaryPhone' in contact ? contact.primaryPhone : contact.maskedPhone;
  if (!phone) return '--';
  const normalized = phone.replace(/\s+/g, '');
  if (normalized.includes('****')) return normalized;
  if (normalized.length < 7) return '****';
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

function contactGroups(record: Record<string, unknown>): string[] {
  return contactRecord(record)
    .groupIds.map((id) => groupNameById.value.get(id))
    .filter((name): name is string => Boolean(name));
}

function personTypeLabel(personType: PersonType): string {
  return personType === personTypeValue.GospelFriend ? '福音朋友' : '会友';
}

function openCreate(): void {
  editingContactId.value = null;
  editorOpen.value = true;
}

function openEdit(record: Record<string, unknown>): void {
  editingContactId.value = contactRecord(record).id;
  editorOpen.value = true;
}

function requestDelete(record: Record<string, unknown>): void {
  pendingDelete.value = contactRecord(record);
}

async function confirmDelete(): Promise<void> {
  if (!pendingDelete.value) return;
  const contactId = pendingDelete.value.id;
  deleting.value = true;
  try {
    await archiveContact(contactId);
    notifySuccess('联系人已移入回收站');
    pendingDelete.value = null;
    selectedRowKeys.value = selectedRowKeys.value.filter((id) => id !== contactId);
    await loadContacts();
  } finally {
    deleting.value = false;
  }
}

async function handleSaved(): Promise<void> {
  await Promise.allSettled([loadGroups(), loadContacts()]);
}

function exportRequest(): ContactExportRequestDto {
  return {
    ...(searchQuery.value ? { q: searchQuery.value } : {}),
    ...(groupFilter.value ? { group: groupFilter.value } : {}),
    ...(typeFilter.value ? { type: typeFilter.value } : {}),
    ...(selectedRowKeys.value.length ? { contactIds: [...selectedRowKeys.value] } : {}),
  };
}

async function handleExport(): Promise<void> {
  exporting.value = true;
  try {
    await exportContacts(exportRequest());
    notifySuccess('联系人表已下载');
  } catch (error) {
    notifyError(error instanceof Error ? error.message : '导出失败，请稍后重试');
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <desktop-management-shell selected="contacts" title="联系人管理">
    <template #topbar-actions>
      <span v-if="selectedRowKeys.length" class="selection-count">
        已选 {{ selectedRowKeys.length }} 人
      </span>
    </template>

    <section class="contacts-toolbar" aria-label="联系人筛选与操作">
      <div class="contacts-toolbar__filters">
        <a-input-search
          v-model:value="searchDraft"
          class="contact-search"
          placeholder="姓名、拼音或手机号"
          enter-button="搜索"
          allow-clear
          @search="applySearch"
        />
        <a-select
          v-model:value="typeFilter"
          class="filter-select"
          placeholder="联系人类型"
          allow-clear
          @change="applyFilters"
        >
          <a-select-option :value="personTypeValue.Member">会友</a-select-option>
          <a-select-option :value="personTypeValue.GospelFriend">福音朋友</a-select-option>
        </a-select>
        <a-select
          v-model:value="groupFilter"
          class="filter-select filter-select--group"
          :loading="groupsLoading"
          placeholder="所属分组"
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
        <a-tooltip title="重置筛选">
          <a-button aria-label="重置筛选" @click="resetFilters">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
      </div>

      <a-space>
        <a-popover title="显示列" placement="bottomRight" trigger="click">
          <template #content>
            <div class="column-options">
              <a-checkbox
                v-for="option in columnOptions"
                :key="option.key"
                :checked="visibleColumnKeys.includes(option.key)"
                @change="toggleColumn(option.key)"
              >
                {{ option.label }}
              </a-checkbox>
            </div>
          </template>
          <a-tooltip title="自定义显示列">
            <a-button aria-label="自定义显示列">
              <template #icon><setting-outlined /></template>
            </a-button>
          </a-tooltip>
        </a-popover>
        <a-button @click="importOpen = true">
          <template #icon><upload-outlined /></template>
          导入
        </a-button>
        <a-button :loading="exporting" @click="handleExport">
          <template #icon><download-outlined /></template>
          {{ selectedRowKeys.length ? `导出已选 (${selectedRowKeys.length})` : '导出' }}
        </a-button>
        <a-button type="primary" @click="openCreate">
          <template #icon><plus-outlined /></template>
          新增联系人
        </a-button>
      </a-space>
    </section>

    <div v-if="groupError" class="contacts-read-error" role="alert">
      <span>分组选项加载失败：{{ groupError }}</span>
      <a-button :loading="groupsLoading" @click="loadGroups">重试分组选项</a-button>
    </div>

    <section class="contacts-table" aria-label="联系人列表">
      <div v-if="listError" class="contacts-read-error" role="alert">
        <span>联系人列表加载失败：{{ listError }}</span>
        <a-button :loading="loading" @click="loadContacts">重试</a-button>
      </div>
      <a-table
        v-else
        row-key="id"
        :columns="columns"
        :data-source="rows"
        :loading="loading"
        :pagination="pagination"
        :row-selection="{
          selectedRowKeys,
          onChange: handleSelectionChange,
        }"
        :scroll="{ x: 900 }"
        size="middle"
        @change="handleTableChange"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'displayName'">
            <a-button type="link" class="name-button" @click="openEdit(record)">
              {{ record.displayName }}
            </a-button>
          </template>
          <template v-else-if="column.key === 'phone'">
            <span class="phone-value">{{ phoneText(record) }}</span>
          </template>
          <template v-else-if="column.key === 'personType'">
            <a-tag :color="record.personType === personTypeValue.GospelFriend ? 'orange' : 'green'">
              {{ personTypeLabel(record.personType) }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'groups'">
            <a-space v-if="contactGroups(record).length" :size="[4, 4]" wrap>
              <a-tag v-for="name in contactGroups(record)" :key="name">{{ name }}</a-tag>
            </a-space>
            <span v-else class="empty-value">--</span>
          </template>
          <template v-else-if="column.key === 'actions'">
            <a-space :size="2">
              <a-tooltip title="编辑联系人">
                <a-button type="text" aria-label="编辑联系人" @click="openEdit(record)">
                  <template #icon><edit-outlined /></template>
                </a-button>
              </a-tooltip>
              <a-tooltip title="移入回收站">
                <a-button type="text" danger aria-label="移入回收站" @click="requestDelete(record)">
                  <template #icon><delete-outlined /></template>
                </a-button>
              </a-tooltip>
            </a-space>
          </template>
        </template>
      </a-table>
    </section>

    <contact-editor-drawer
      :open="editorOpen"
      :contact-id="editingContactId"
      :groups="groups"
      @close="editorOpen = false"
      @saved="handleSaved"
    />

    <contact-import-wizard
      :open="importOpen"
      :groups="groups"
      @close="importOpen = false"
      @imported="handleSaved"
    />

    <a-modal
      :open="Boolean(pendingDelete)"
      title="确认删除联系人"
      ok-text="移入回收站"
      cancel-text="取消"
      :confirm-loading="deleting"
      :ok-button-props="{ danger: true, size: 'large' }"
      :cancel-button-props="{ size: 'large' }"
      :mask-closable="false"
      @ok="confirmDelete"
      @cancel="pendingDelete = null"
    >
      <div class="delete-confirmation">
        <strong>确定删除“{{ pendingDelete?.displayName }}”吗？</strong>
        <p>联系人将移入回收站，当前列表中不再显示。</p>
      </div>
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.selection-count {
  color: var(--color-brand);
  font-size: 14px;
  font-weight: 600;
}

.contacts-toolbar {
  display: flex;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
  background: var(--color-surface);
}

.contacts-toolbar__filters {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.contact-search {
  width: 300px;
}

.filter-select {
  width: 142px;
}

.filter-select--group {
  width: 176px;
}

.column-options {
  display: flex;
  min-width: 130px;
  flex-direction: column;
  gap: 10px;
}

.contacts-read-error {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  color: var(--color-danger);
}

.contacts-table {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
}

.contacts-table :deep(.ant-table-wrapper),
.contacts-table :deep(.ant-table) {
  border-radius: 0;
}

.contacts-table :deep(.ant-table-pagination) {
  margin-right: 16px;
}

.name-button {
  height: auto;
  padding: 0;
  font-weight: 600;
}

.phone-value {
  font-variant-numeric: tabular-nums;
}

.empty-value {
  color: var(--color-text-secondary);
}

.delete-confirmation {
  padding: 16px 4px 10px;
}

.delete-confirmation strong {
  display: block;
  color: var(--color-text);
  font-size: 22px;
  line-height: 1.5;
}

.delete-confirmation p {
  margin: 14px 0 0;
  color: var(--color-danger);
  font-size: 17px;
  line-height: 1.6;
}
</style>
