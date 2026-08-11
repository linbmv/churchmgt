<script setup lang="ts">
import type { PrayerVisibility } from '@pacams/shared';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  HeartOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Drawer as ADrawer,
  Empty as AEmpty,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Table as ATable,
  Tag as ATag,
  Textarea as ATextarea,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import type { TableColumnType } from 'ant-design-vue';
import { computed, onMounted, reactive, ref } from 'vue';

import {
  PRAYER_VISIBILITY_OPTIONS,
  describePrayerApiError,
  formatPrayerDateTime,
  prayerVisibilityOption,
  type PrayerItemDto,
  type PrayerUpdateDto,
  usePrayerApi,
} from '@/composables/prayer';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

type PrayerStatusFilter = 'all' | 'open' | 'answered';

interface PrayerEditorState {
  title: string;
  content: string;
  visibility: PrayerVisibility;
}

const prayerApi = usePrayerApi();
const authStore = useAuthStore();
const items = ref<PrayerItemDto[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const searchText = ref('');
const statusFilter = ref<PrayerStatusFilter>('all');
const visibilityFilter = ref<PrayerVisibility>();
const selectedPrayer = ref<PrayerItemDto | null>(null);
const detailOpen = ref(false);
const editorOpen = ref(false);
const editingId = ref<string | null>(null);
const saving = ref(false);
const updateOpen = ref(false);
const updateTarget = ref<PrayerItemDto | null>(null);
const updateContent = ref('');
const updating = ref(false);
const transitioningId = ref<string | null>(null);
const deletingId = ref<string | null>(null);
let latestRequest = 0;

const editor = reactive<PrayerEditorState>({
  title: '',
  content: '',
  visibility: 'workers',
});

const counts = computed(() => ({
  total: items.value.length,
  open: items.value.filter((item) => !item.isAnswered).length,
  answered: items.value.filter((item) => item.isAnswered).length,
}));

const filteredItems = computed(() => {
  const query = searchText.value.trim().toLocaleLowerCase('zh-CN');
  return [...items.value]
    .filter((item) => {
      if (statusFilter.value === 'open' && item.isAnswered) return false;
      if (statusFilter.value === 'answered' && !item.isAnswered) return false;
      if (visibilityFilter.value && item.visibility !== visibilityFilter.value) return false;
      if (!query) return true;
      return [item.title, item.content ?? '', item.authorName ?? '']
        .join('\n')
        .toLocaleLowerCase('zh-CN')
        .includes(query);
    })
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
});

const columns: TableColumnType<PrayerItemDto>[] = [
  { title: '代祷事项', key: 'title', minWidth: 320 },
  { title: '可见范围', key: 'visibility', width: 120 },
  { title: '状态', key: 'status', width: 120 },
  { title: '发布者', key: 'author', width: 140 },
  { title: '进展', key: 'updates', width: 90, align: 'center' },
  { title: '最近更新', key: 'updatedAt', width: 180 },
  { title: '操作', key: 'actions', width: 260, fixed: 'right' },
];

function prayerRecord(record: Record<string, unknown>): PrayerItemDto {
  return record as unknown as PrayerItemDto;
}

function canManageItem(item: PrayerItemDto): boolean {
  return Boolean(
    item.authorId === authStore.user?.id ||
    authStore.user?.roles.some((role) => role === 'admin' || role === 'super_admin'),
  );
}

function replaceItem(next: PrayerItemDto): void {
  const index = items.value.findIndex((item) => item.id === next.id);
  if (index < 0) {
    items.value = [next, ...items.value];
  } else {
    const nextItems = [...items.value];
    nextItems[index] = next;
    items.value = nextItems;
  }
  if (selectedPrayer.value?.id === next.id) selectedPrayer.value = next;
  if (updateTarget.value?.id === next.id) updateTarget.value = next;
}

async function loadPrayers(showError = true): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  loadError.value = null;
  try {
    const nextItems = await prayerApi.list(showError);
    if (request !== latestRequest) return;
    items.value = nextItems;
    if (selectedPrayer.value) {
      selectedPrayer.value = nextItems.find((item) => item.id === selectedPrayer.value?.id) ?? null;
      if (!selectedPrayer.value) detailOpen.value = false;
    }
  } catch (error) {
    if (request === latestRequest) {
      items.value = [];
      selectedPrayer.value = null;
      detailOpen.value = false;
      loadError.value = describePrayerApiError(error, '加载代祷事项');
    }
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function resetFilters(): void {
  searchText.value = '';
  statusFilter.value = 'all';
  visibilityFilter.value = undefined;
}

function openDetails(item: PrayerItemDto): void {
  selectedPrayer.value = item;
  detailOpen.value = true;
}

function customRow(record: Record<string, unknown>): Record<string, unknown> {
  return {
    onClick: () => openDetails(prayerRecord(record)),
    style: { cursor: 'pointer' },
  };
}

function openCreate(): void {
  actionError.value = null;
  editingId.value = null;
  editor.title = '';
  editor.content = '';
  editor.visibility = 'workers';
  editorOpen.value = true;
}

function openEdit(item: PrayerItemDto): void {
  actionError.value = null;
  editingId.value = item.id;
  editor.title = item.title;
  editor.content = item.content ?? '';
  editor.visibility = item.visibility;
  editorOpen.value = true;
}

async function savePrayer(): Promise<void> {
  const title = editor.title.trim();
  const content = editor.content.trim();
  if (!title) {
    notifyError('请填写代祷事项标题');
    return;
  }

  saving.value = true;
  try {
    const saved = editingId.value
      ? await prayerApi.update(editingId.value, {
          title,
          content,
          visibility: editor.visibility,
        })
      : await prayerApi.create({
          title,
          ...(content ? { content } : {}),
          visibility: editor.visibility,
        });
    replaceItem(saved);
    editorOpen.value = false;
    notifySuccess(editingId.value ? '代祷事项已更新' : '代祷事项已发布');
  } catch (error) {
    actionError.value = describePrayerApiError(
      error,
      editingId.value ? '更新代祷事项' : '发布代祷事项',
    );
  } finally {
    saving.value = false;
  }
}

function openUpdate(item: PrayerItemDto): void {
  actionError.value = null;
  updateTarget.value = item;
  updateContent.value = '';
  updateOpen.value = true;
}

async function saveUpdate(): Promise<void> {
  const target = updateTarget.value;
  const content = updateContent.value.trim();
  if (!target || !content) {
    notifyError('请填写进展或感恩见证');
    return;
  }

  updating.value = true;
  try {
    const update = await prayerApi.addUpdate(target.id, content);
    replaceItem({ ...target, updates: [...target.updates, update] });
    updateOpen.value = false;
    notifySuccess('代祷进展已记录');
  } catch (error) {
    actionError.value = describePrayerApiError(error, '记录代祷进展');
  } finally {
    updating.value = false;
  }
}

async function toggleAnswered(item: PrayerItemDto): Promise<void> {
  actionError.value = null;
  transitioningId.value = item.id;
  try {
    if (item.isAnswered) {
      const reopened = await prayerApi.update(item.id, { isAnswered: false });
      replaceItem(reopened);
      notifySuccess('代祷事项已恢复为进行中');
      return;
    }

    const answered = await prayerApi.markAnswered(item.id);
    replaceItem(answered ?? { ...item, isAnswered: true, answeredAt: null });
    notifySuccess('代祷事项已归档为蒙应允');
  } catch (error) {
    actionError.value = describePrayerApiError(error, '更新祷告归档状态');
  } finally {
    transitioningId.value = null;
  }
}

function confirmDelete(item: PrayerItemDto): void {
  AModal.confirm({
    title: `删除代祷事项“${item.title}”？`,
    content: '该事项及其全部进展会一并删除，操作无法撤销。',
    okText: '删除事项',
    cancelText: '取消',
    okButtonProps: { danger: true },
    async onOk() {
      deletingId.value = item.id;
      try {
        await prayerApi.remove(item.id);
        items.value = items.value.filter((candidate) => candidate.id !== item.id);
        if (selectedPrayer.value?.id === item.id) {
          selectedPrayer.value = null;
          detailOpen.value = false;
        }
        notifySuccess('代祷事项已删除');
      } catch (error) {
        actionError.value = describePrayerApiError(error, '删除代祷事项');
        throw error;
      } finally {
        deletingId.value = null;
      }
    },
  });
}

function updateAuthorLabel(update: PrayerUpdateDto): string {
  return update.authorName || '同工';
}

onMounted(() => {
  void loadPrayers();
});
</script>

<template>
  <desktop-management-shell selected="prayer" title="祷告管理与归档">
    <section class="prayer-summary" aria-label="代祷事项摘要">
      <article>
        <span>全部事项</span>
        <strong>{{ counts.total }}</strong>
      </article>
      <article class="prayer-summary__open">
        <span>进行中</span>
        <strong>{{ counts.open }}</strong>
      </article>
      <article class="prayer-summary__answered">
        <span>蒙应允归档</span>
        <strong>{{ counts.answered }}</strong>
      </article>
    </section>

    <a-alert
      v-if="loadError"
      class="prayer-alert"
      type="error"
      show-icon
      message="代祷事项加载失败"
      :description="loadError"
    />
    <a-alert
      v-if="actionError"
      class="prayer-alert"
      type="error"
      show-icon
      closable
      message="祷告操作未完成"
      :description="actionError"
      @close="actionError = null"
    />

    <section class="prayer-panel" aria-labelledby="prayer-archive-title">
      <header class="prayer-panel__heading">
        <div>
          <h1 id="prayer-archive-title">代祷事项</h1>
          <p>管理可见范围、记录进展，并将蒙应允事项归档留存。</p>
        </div>
        <a-space>
          <a-tooltip title="从服务端重新加载">
            <a-button :loading="loading" @click="loadPrayers()">
              <template #icon><reload-outlined /></template>
              刷新
            </a-button>
          </a-tooltip>
          <a-button type="primary" @click="openCreate">
            <template #icon><plus-outlined /></template>
            发布代祷事项
          </a-button>
        </a-space>
      </header>

      <div class="prayer-filters" aria-label="代祷事项筛选">
        <a-input
          v-model:value="searchText"
          class="prayer-filters__search"
          allow-clear
          placeholder="搜索标题、内容或发布者"
        >
          <template #prefix><search-outlined /></template>
        </a-input>
        <a-select v-model:value="statusFilter" class="prayer-filters__select" aria-label="状态">
          <a-select-option value="all">全部状态</a-select-option>
          <a-select-option value="open">进行中</a-select-option>
          <a-select-option value="answered">蒙应允归档</a-select-option>
        </a-select>
        <a-select
          v-model:value="visibilityFilter"
          class="prayer-filters__select"
          allow-clear
          placeholder="全部可见范围"
          aria-label="可见范围"
        >
          <a-select-option
            v-for="option in PRAYER_VISIBILITY_OPTIONS"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </a-select-option>
        </a-select>
        <a-button @click="resetFilters">重置</a-button>
        <span class="prayer-filters__result">当前 {{ filteredItems.length }} 项</span>
      </div>

      <a-table
        row-key="id"
        :columns="columns"
        :data-source="filteredItems"
        :loading="loading"
        :custom-row="customRow"
        :pagination="{ pageSize: 12, showSizeChanger: false }"
        :scroll="{ x: 1130 }"
      >
        <template #emptyText>
          <a-empty description="没有符合条件的代祷事项" />
        </template>

        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'title'">
            <button
              class="prayer-title-button"
              type="button"
              @click.stop="openDetails(prayerRecord(record))"
            >
              <heart-outlined />
              <span>{{ prayerRecord(record).title }}</span>
            </button>
            <p class="prayer-table-summary">
              {{ prayerRecord(record).content || '未填写补充内容' }}
            </p>
          </template>

          <template v-else-if="column.key === 'visibility'">
            <a-tag :color="prayerVisibilityOption(prayerRecord(record).visibility).color">
              {{ prayerVisibilityOption(prayerRecord(record).visibility).shortLabel }}
            </a-tag>
          </template>

          <template v-else-if="column.key === 'status'">
            <a-tag :color="prayerRecord(record).isAnswered ? 'green' : 'processing'">
              {{ prayerRecord(record).isAnswered ? '已蒙应允' : '进行中' }}
            </a-tag>
          </template>

          <template v-else-if="column.key === 'author'">
            {{ prayerRecord(record).authorName || '匿名' }}
          </template>

          <template v-else-if="column.key === 'updates'">
            {{ prayerRecord(record).updates.length }}
          </template>

          <template v-else-if="column.key === 'updatedAt'">
            {{ formatPrayerDateTime(prayerRecord(record).updatedAt) }}
          </template>

          <template v-else-if="column.key === 'actions'">
            <a-space v-if="canManageItem(prayerRecord(record))" size="small" @click.stop>
              <a-button size="small" @click="openUpdate(prayerRecord(record))">记录进展</a-button>
              <a-button
                size="small"
                :loading="transitioningId === prayerRecord(record).id"
                :disabled="transitioningId !== null"
                @click="toggleAnswered(prayerRecord(record))"
              >
                {{ prayerRecord(record).isAnswered ? '恢复' : '归档' }}
              </a-button>
              <a-tooltip title="编辑事项">
                <a-button
                  size="small"
                  aria-label="编辑事项"
                  @click="openEdit(prayerRecord(record))"
                >
                  <template #icon><edit-outlined /></template>
                </a-button>
              </a-tooltip>
              <a-tooltip title="删除事项">
                <a-button
                  danger
                  size="small"
                  aria-label="删除事项"
                  :loading="deletingId === prayerRecord(record).id"
                  @click="confirmDelete(prayerRecord(record))"
                >
                  <template #icon><delete-outlined /></template>
                </a-button>
              </a-tooltip>
            </a-space>
            <a-button v-else size="small" @click.stop="openDetails(prayerRecord(record))"
              >查看</a-button
            >
          </template>
        </template>
      </a-table>
    </section>

    <a-drawer v-model:open="detailOpen" title="代祷事项详情" :width="580" destroy-on-close>
      <template v-if="selectedPrayer" #extra>
        <a-space v-if="canManageItem(selectedPrayer)">
          <a-button size="small" @click="openUpdate(selectedPrayer)">记录进展</a-button>
          <a-button size="small" @click="openEdit(selectedPrayer)">编辑</a-button>
        </a-space>
      </template>

      <article v-if="selectedPrayer" class="prayer-detail">
        <header>
          <span class="prayer-detail__icon"><heart-outlined /></span>
          <div>
            <h2>{{ selectedPrayer.title }}</h2>
            <p>
              {{ selectedPrayer.authorName || '匿名' }} ·
              {{ formatPrayerDateTime(selectedPrayer.createdAt) }}
            </p>
          </div>
        </header>
        <div class="prayer-detail__tags">
          <a-tag :color="prayerVisibilityOption(selectedPrayer.visibility).color">
            {{ prayerVisibilityOption(selectedPrayer.visibility).label }}
          </a-tag>
          <a-tag :color="selectedPrayer.isAnswered ? 'green' : 'processing'">
            {{ selectedPrayer.isAnswered ? '已蒙应允' : '进行中' }}
          </a-tag>
        </div>
        <p class="prayer-detail__content">{{ selectedPrayer.content || '未填写补充内容。' }}</p>

        <section v-if="selectedPrayer.isAnswered" class="prayer-detail__answered">
          <check-circle-outlined />
          <span>
            已蒙应允{{
              selectedPrayer.answeredAt
                ? ` · ${formatPrayerDateTime(selectedPrayer.answeredAt)}`
                : ''
            }}
          </span>
        </section>

        <section class="prayer-detail__updates" aria-labelledby="prayer-updates-title">
          <header>
            <h3 id="prayer-updates-title">进展与感恩见证</h3>
            <span>{{ selectedPrayer.updates.length }} 条</span>
          </header>
          <a-empty v-if="selectedPrayer.updates.length === 0" description="尚未记录进展" />
          <ol v-else>
            <li v-for="update in selectedPrayer.updates" :key="update.id">
              <span class="prayer-detail__dot" aria-hidden="true" />
              <div>
                <header>
                  <strong>{{ updateAuthorLabel(update) }}</strong>
                  <time>{{ formatPrayerDateTime(update.createdAt) }}</time>
                </header>
                <p>{{ update.content }}</p>
              </div>
            </li>
          </ol>
        </section>
      </article>
    </a-drawer>

    <a-modal
      v-model:open="editorOpen"
      :title="editingId ? '编辑代祷事项' : '发布代祷事项'"
      :width="620"
      :ok-text="editingId ? '保存修改' : '发布事项'"
      cancel-text="取消"
      :confirm-loading="saving"
      :mask-closable="false"
      @ok="savePrayer"
    >
      <a-form :model="editor" layout="vertical" :disabled="saving">
        <a-alert
          v-if="actionError"
          type="error"
          show-icon
          closable
          class="prayer-modal-alert"
          message="保存失败"
          :description="actionError"
          @close="actionError = null"
        />
        <a-form-item label="标题" required>
          <a-input
            v-model:value="editor.title"
            :maxlength="120"
            show-count
            placeholder="例如：为家人手术祷告"
          />
        </a-form-item>
        <a-form-item label="内容">
          <a-textarea
            v-model:value="editor.content"
            :rows="5"
            :maxlength="3000"
            show-count
            placeholder="写下需要代祷的内容"
          />
        </a-form-item>
        <a-form-item label="可见范围" required>
          <a-select v-model:value="editor.visibility">
            <a-select-option
              v-for="option in PRAYER_VISIBILITY_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }} · {{ option.description }}
            </a-select-option>
          </a-select>
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      v-model:open="updateOpen"
      title="记录代祷进展"
      :width="600"
      ok-text="保存进展"
      cancel-text="取消"
      :confirm-loading="updating"
      :mask-closable="false"
      @ok="saveUpdate"
    >
      <a-form layout="vertical" :disabled="updating">
        <a-alert
          v-if="actionError"
          type="error"
          show-icon
          closable
          class="prayer-modal-alert"
          message="进展未保存"
          :description="actionError"
          @close="actionError = null"
        />
        <a-form-item label="代祷事项">
          <a-input :value="updateTarget?.title ?? ''" disabled />
        </a-form-item>
        <a-form-item label="进展或感恩见证" required>
          <a-textarea
            v-model:value="updateContent"
            :rows="6"
            :maxlength="3000"
            show-count
            placeholder="记录最新进展或蒙恩见证"
          />
        </a-form-item>
      </a-form>
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.prayer-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(180px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.prayer-summary article {
  display: flex;
  min-height: 86px;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  border: 1px solid var(--color-border);
  border-top: 3px solid #64748b;
  border-radius: 8px;
  background: var(--color-surface);
}

.prayer-summary__open {
  border-top-color: var(--color-brand) !important;
}

.prayer-summary__answered {
  border-top-color: #4f8a69 !important;
}

.prayer-summary span {
  color: var(--color-text-secondary);
}

.prayer-summary strong {
  color: var(--color-text);
  font-size: 28px;
}

.prayer-alert {
  margin-bottom: 16px;
}

.prayer-modal-alert {
  margin-bottom: 16px;
}

.prayer-panel {
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.prayer-panel__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--color-border);
}

.prayer-panel__heading h1,
.prayer-panel__heading p {
  margin: 0;
}

.prayer-panel__heading h1 {
  font-size: 20px;
}

.prayer-panel__heading p {
  margin-top: 2px;
  color: var(--color-text-secondary);
}

.prayer-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--color-border);
  background: #fafcfb;
}

.prayer-filters__search {
  width: min(360px, 35vw);
}

.prayer-filters__select {
  width: 170px;
}

.prayer-filters__result {
  margin-left: auto;
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.prayer-title-button {
  display: inline-flex;
  max-width: 100%;
  align-items: center;
  gap: 7px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-weight: 700;
  text-align: left;
}

.prayer-title-button span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.prayer-table-summary {
  display: -webkit-box;
  overflow: hidden;
  margin: 4px 0 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}

.prayer-detail > header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.prayer-detail__icon {
  display: grid;
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 50%;
  background: #e8f4ee;
  color: var(--color-brand-active);
  font-size: 22px;
  place-items: center;
}

.prayer-detail h2,
.prayer-detail p {
  margin: 0;
}

.prayer-detail > header h2 {
  font-size: 21px;
}

.prayer-detail > header p {
  margin-top: 3px;
  color: var(--color-text-secondary);
}

.prayer-detail__tags {
  display: flex;
  gap: 6px;
  margin-top: 16px;
}

.prayer-detail__content {
  margin-top: 16px !important;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 7px;
  background: var(--color-canvas);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.prayer-detail__answered {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 7px;
  background: #edf8f1;
  color: #27704d;
  font-weight: 700;
}

.prayer-detail__updates {
  margin-top: 22px;
}

.prayer-detail__updates > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--color-border);
}

.prayer-detail__updates h3 {
  margin: 0;
  font-size: 17px;
}

.prayer-detail__updates > header span {
  color: var(--color-text-secondary);
}

.prayer-detail__updates ol {
  display: grid;
  gap: 15px;
  margin: 16px 0 0;
  padding: 0;
  list-style: none;
}

.prayer-detail__updates li {
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr);
  gap: 9px;
}

.prayer-detail__dot {
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--color-accent);
}

.prayer-detail__updates li header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.prayer-detail__updates time {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.prayer-detail__updates li p {
  margin-top: 3px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 1100px) {
  .prayer-panel__heading,
  .prayer-filters {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .prayer-filters__result {
    width: 100%;
    margin-left: 0;
  }
}
</style>
