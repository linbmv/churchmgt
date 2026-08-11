<script setup lang="ts">
import type { PrayerVisibility } from '@pacams/shared';
import {
  Button as VanButton,
  Empty as VanEmpty,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Popup as VanPopup,
  PullRefresh as VanPullRefresh,
  Radio as VanRadio,
  RadioGroup as VanRadioGroup,
  Tab as VanTab,
  Tabs as VanTabs,
  showConfirmDialog,
} from 'vant';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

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

type PrayerTab = 'open' | 'answered';

interface PrayerFormState {
  title: string;
  content: string;
  visibility: PrayerVisibility;
}

const router = useRouter();
const authStore = useAuthStore();
const prayerApi = usePrayerApi();

const items = ref<PrayerItemDto[]>([]);
const activeTab = ref<PrayerTab>('open');
const loading = ref(false);
const refreshing = ref(false);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const submitting = ref(false);
const answeringId = ref<string | null>(null);
const expandedIds = ref<Set<string>>(new Set());
const createSheetOpen = ref(false);
const updateSheetOpen = ref(false);
const selectedPrayer = ref<PrayerItemDto | null>(null);
let latestRequest = 0;

const createForm = reactive<PrayerFormState>({
  title: '',
  content: '',
  visibility: 'workers',
});
const updateForm = reactive({ content: '' });

const visibleItems = computed(() =>
  items.value.filter((item) =>
    activeTab.value === 'answered' ? item.isAnswered : !item.isAnswered,
  ),
);

const tabCounts = computed(() => ({
  open: items.value.filter((item) => !item.isAnswered).length,
  answered: items.value.filter((item) => item.isAnswered).length,
}));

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
    return;
  }
  const nextItems = [...items.value];
  nextItems[index] = next;
  items.value = nextItems;
}

async function loadPrayers(showError = true): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  loadError.value = null;
  try {
    const nextItems = await prayerApi.list(showError);
    if (request !== latestRequest) return;
    items.value = nextItems;
  } catch (error) {
    if (request === latestRequest) {
      items.value = [];
      loadError.value = describePrayerApiError(error, '加载代祷事项');
    }
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

async function refresh(): Promise<void> {
  refreshing.value = true;
  try {
    await loadPrayers();
  } finally {
    refreshing.value = false;
  }
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

function toggleExpanded(id: string): void {
  const next = new Set(expandedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expandedIds.value = next;
}

function resetCreateForm(): void {
  createForm.title = '';
  createForm.content = '';
  createForm.visibility = 'workers';
}

function openCreate(): void {
  actionError.value = null;
  resetCreateForm();
  createSheetOpen.value = true;
}

async function submitCreate(): Promise<void> {
  const title = createForm.title.trim();
  const content = createForm.content.trim();
  if (!title) {
    notifyError('请填写代祷事项标题');
    return;
  }

  submitting.value = true;
  try {
    const created = await prayerApi.create({
      title,
      ...(content ? { content } : {}),
      visibility: createForm.visibility,
    });
    items.value = [created, ...items.value];
    activeTab.value = 'open';
    createSheetOpen.value = false;
    notifySuccess('代祷事项已发布');
  } catch (error) {
    actionError.value = describePrayerApiError(error, '发布代祷事项');
  } finally {
    submitting.value = false;
  }
}

function openUpdate(item: PrayerItemDto): void {
  actionError.value = null;
  selectedPrayer.value = item;
  updateForm.content = '';
  updateSheetOpen.value = true;
}

async function submitUpdate(): Promise<void> {
  const prayer = selectedPrayer.value;
  const content = updateForm.content.trim();
  if (!prayer || !content) {
    notifyError('请填写进展内容');
    return;
  }

  submitting.value = true;
  try {
    const update = await prayerApi.addUpdate(prayer.id, content);
    const next: PrayerItemDto = {
      ...prayer,
      updates: [...prayer.updates, update],
    };
    replaceItem(next);
    expandedIds.value = new Set(expandedIds.value).add(prayer.id);
    updateSheetOpen.value = false;
    notifySuccess('进展已记录');
  } catch (error) {
    actionError.value = describePrayerApiError(error, '记录代祷进展');
  } finally {
    submitting.value = false;
  }
}

async function markAnswered(item: PrayerItemDto): Promise<void> {
  try {
    await showConfirmDialog({
      title: '标记蒙应允',
      message: '确认将这项代祷标记为已蒙应允吗？',
      confirmButtonText: '确认标记',
      cancelButtonText: '再想想',
      confirmButtonColor: 'var(--color-brand)',
    });
  } catch {
    return;
  }

  answeringId.value = item.id;
  actionError.value = null;
  try {
    const answered = await prayerApi.markAnswered(item.id);
    if (answered) {
      replaceItem(answered);
    } else {
      // The documented endpoint may return 204; the boolean transition is still confirmed by 2xx.
      replaceItem({ ...item, isAnswered: true, answeredAt: null });
    }
    notifySuccess('已标记为蒙应允');
  } catch (error) {
    actionError.value = describePrayerApiError(error, '标记蒙应允');
  } finally {
    answeringId.value = null;
  }
}

function updateAuthorLabel(item: PrayerUpdateDto): string {
  return item.authorName || '同工';
}

onMounted(() => {
  void loadPrayers();
});
</script>

<template>
  <main class="prayer-wall-page">
    <van-nav-bar title="代祷墙" left-arrow safe-area-inset-top @click-left="goHome">
      <template #right>
        <button class="prayer-wall-page__create" type="button" @click="openCreate">
          <van-icon name="plus" size="21" />
          <span>发布</span>
        </button>
      </template>
    </van-nav-bar>

    <van-tabs v-model:active="activeTab" class="prayer-tabs" sticky>
      <van-tab name="open" :title="`进行中 ${tabCounts.open}`" />
      <van-tab name="answered" :title="`已蒙应允 ${tabCounts.answered}`" />
    </van-tabs>

    <van-pull-refresh v-model="refreshing" class="prayer-wall-page__refresh" @refresh="refresh">
      <div v-if="loading && !refreshing" class="prayer-wall-page__state">
        <van-loading color="var(--color-brand)" size="32">正在加载代祷事项</van-loading>
      </div>

      <div v-else-if="loadError" class="prayer-wall-page__state">
        <van-empty image-size="92" description="代祷事项加载失败">
          <p class="prayer-wall-page__error">{{ loadError }}</p>
          <van-button type="primary" plain @click="loadPrayers()">重新加载</van-button>
        </van-empty>
      </div>

      <van-empty
        v-else-if="visibleItems.length === 0"
        class="prayer-wall-page__state"
        image-size="92"
        :description="activeTab === 'open' ? '暂时没有进行中的代祷事项' : '还没有蒙应允的见证'"
      />

      <section v-else class="prayer-list" aria-label="代祷事项列表">
        <article
          v-for="item in visibleItems"
          :key="item.id"
          class="prayer-card"
          :class="{ 'prayer-card--answered': item.isAnswered }"
        >
          <header class="prayer-card__header">
            <div class="prayer-card__title-wrap">
              <span class="prayer-card__icon" aria-hidden="true">
                <van-icon :name="item.isAnswered ? 'passed' : 'like-o'" size="23" />
              </span>
              <div>
                <h1>{{ item.title }}</h1>
                <p>{{ item.authorName || '匿名' }} · {{ formatPrayerDateTime(item.createdAt) }}</p>
              </div>
            </div>
            <span
              class="prayer-card__visibility"
              :class="`prayer-card__visibility--${item.visibility}`"
            >
              {{ prayerVisibilityOption(item.visibility).shortLabel }}
            </span>
          </header>

          <p v-if="item.content" class="prayer-card__content">{{ item.content }}</p>

          <div v-if="item.isAnswered" class="prayer-card__answered-note">
            <van-icon name="passed" size="18" />
            <span
              >已蒙应允{{
                item.answeredAt ? ` · ${formatPrayerDateTime(item.answeredAt)}` : ''
              }}</span
            >
          </div>

          <button
            v-if="item.updates.length > 0"
            class="prayer-card__updates-toggle"
            type="button"
            :aria-expanded="expandedIds.has(item.id)"
            @click="toggleExpanded(item.id)"
          >
            <span>{{ item.updates.length }} 条进展</span>
            <van-icon :name="expandedIds.has(item.id) ? 'arrow-up' : 'arrow-down'" size="17" />
          </button>

          <ol v-if="expandedIds.has(item.id)" class="prayer-updates" aria-label="代祷进展">
            <li v-for="update in item.updates" :key="update.id" class="prayer-update">
              <span class="prayer-update__dot" aria-hidden="true" />
              <div>
                <header>
                  <strong>{{ updateAuthorLabel(update) }}</strong>
                  <time>{{ formatPrayerDateTime(update.createdAt) }}</time>
                </header>
                <p>{{ update.content }}</p>
              </div>
            </li>
          </ol>

          <footer class="prayer-card__actions">
            <van-button size="small" plain type="primary" @click="openUpdate(item)">
              <van-icon name="edit" />
              记录进展
            </van-button>
            <van-button
              v-if="canManageItem(item) && !item.isAnswered"
              size="small"
              plain
              type="success"
              :loading="answeringId === item.id"
              :disabled="answeringId !== null"
              @click="markAnswered(item)"
            >
              <van-icon name="passed" />
              标记蒙应允
            </van-button>
          </footer>
        </article>
      </section>
    </van-pull-refresh>

    <p
      v-if="actionError && !createSheetOpen && !updateSheetOpen"
      class="prayer-wall-page__action-error"
      role="alert"
    >
      {{ actionError }}
    </p>

    <van-popup
      v-model:show="createSheetOpen"
      class="prayer-sheet"
      position="bottom"
      round
      closeable
      safe-area-inset-bottom
    >
      <header class="prayer-sheet__header">
        <h2>发布代祷事项</h2>
        <p>请避免填写不必要的敏感个人资料。</p>
      </header>
      <form class="prayer-sheet__form" @submit.prevent="submitCreate">
        <p v-if="actionError" class="prayer-sheet__error" role="alert">{{ actionError }}</p>
        <van-field
          v-model="createForm.title"
          label="标题"
          placeholder="例如：为家人手术祷告"
          maxlength="120"
          show-word-limit
          required
        />
        <van-field
          v-model="createForm.content"
          label="内容"
          type="textarea"
          rows="4"
          autosize
          maxlength="3000"
          show-word-limit
          placeholder="写下希望大家代祷的内容（可选）"
        />
        <fieldset class="visibility-picker">
          <legend>可见范围</legend>
          <van-radio-group v-model="createForm.visibility">
            <label
              v-for="option in PRAYER_VISIBILITY_OPTIONS"
              :key="option.value"
              class="visibility-option"
              :class="{ 'visibility-option--active': createForm.visibility === option.value }"
            >
              <van-radio :name="option.value" icon-size="22" />
              <span>
                <strong>{{ option.label }}</strong>
                <small>{{ option.description }}</small>
              </span>
            </label>
          </van-radio-group>
        </fieldset>
        <van-button
          class="prayer-sheet__submit"
          block
          type="primary"
          native-type="submit"
          :loading="submitting"
        >
          发布代祷事项
        </van-button>
      </form>
    </van-popup>

    <van-popup
      v-model:show="updateSheetOpen"
      class="prayer-sheet"
      position="bottom"
      round
      closeable
      safe-area-inset-bottom
    >
      <header class="prayer-sheet__header">
        <h2>记录进展</h2>
        <p>{{ selectedPrayer?.title || '代祷事项' }}</p>
      </header>
      <form class="prayer-sheet__form" @submit.prevent="submitUpdate">
        <p v-if="actionError" class="prayer-sheet__error" role="alert">{{ actionError }}</p>
        <van-field
          v-model="updateForm.content"
          label="进展"
          type="textarea"
          rows="5"
          autosize
          maxlength="3000"
          show-word-limit
          placeholder="记录新的进展或感恩见证"
          required
        />
        <van-button
          class="prayer-sheet__submit"
          block
          type="primary"
          native-type="submit"
          :loading="submitting"
        >
          保存进展
        </van-button>
      </form>
    </van-popup>
  </main>
</template>

<style scoped>
.prayer-wall-page {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
  flex-direction: column;
}

.prayer-wall-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.prayer-wall-page :deep(.van-nav-bar__title),
.prayer-tabs :deep(.van-tab) {
  font-size: var(--app-font-size);
}

.prayer-wall-page__create {
  display: inline-flex;
  min-width: var(--touch-target-size);
  min-height: var(--touch-target-size);
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-weight: 700;
}

.prayer-tabs {
  --van-tabs-bottom-bar-color: var(--color-brand);
  --van-tab-active-text-color: var(--color-brand-active);
}

.prayer-wall-page__refresh {
  min-height: 0;
  flex: 1;
}

.prayer-wall-page__state {
  display: grid;
  min-height: 360px;
  place-items: center;
}

.prayer-wall-page__error,
.prayer-wall-page__action-error,
.prayer-sheet__error {
  margin: 0 16px 12px;
  color: #b42318;
  font-size: 14px;
  line-height: 1.5;
  text-align: center;
}

.prayer-wall-page__action-error {
  margin: 8px 16px 0;
  padding: 10px 12px;
  border: 1px solid #f0b8b4;
  border-radius: 7px;
  background: #fff6f5;
  text-align: left;
}

.prayer-list {
  display: grid;
  gap: 12px;
  padding: 14px 12px 32px;
}

.prayer-card {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-left: 4px solid var(--color-brand);
  border-radius: 10px;
  background: var(--color-surface);
  box-shadow: 0 2px 6px rgb(31 41 55 / 4%);
}

.prayer-card--answered {
  border-left-color: #5b8f75;
  background: #fbfefc;
}

.prayer-card__header,
.prayer-card__title-wrap,
.prayer-card__actions,
.prayer-card__answered-note,
.prayer-card__updates-toggle {
  display: flex;
  align-items: center;
}

.prayer-card__header {
  justify-content: space-between;
  gap: 10px;
}

.prayer-card__title-wrap {
  min-width: 0;
  gap: 10px;
}

.prayer-card__title-wrap > div {
  min-width: 0;
}

.prayer-card__icon {
  display: grid;
  width: 42px;
  height: 42px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  place-items: center;
}

.prayer-card--answered .prayer-card__icon {
  background: #e7f4ec;
  color: #28734f;
}

.prayer-card h1,
.prayer-card p {
  margin: 0;
}

.prayer-card h1 {
  overflow: hidden;
  font-size: 19px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.prayer-card__title-wrap p {
  margin-top: 2px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.prayer-card__visibility {
  flex: none;
  padding: 3px 8px;
  border-radius: 999px;
  background: #eaf5ef;
  color: var(--color-brand-active);
  font-size: 13px;
  font-weight: 700;
}

.prayer-card__visibility--group {
  background: #eaf0fb;
  color: #315a91;
}

.prayer-card__visibility--workers {
  background: #fff3df;
  color: #99550e;
}

.prayer-card__content {
  margin-top: 14px !important;
  color: #374151;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.prayer-card__answered-note {
  gap: 6px;
  margin-top: 13px;
  color: #28734f;
  font-size: 14px;
  font-weight: 700;
}

.prayer-card__updates-toggle {
  width: 100%;
  justify-content: space-between;
  margin-top: 14px;
  padding: 9px 0 2px;
  border: 0;
  border-top: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-brand-active);
  font-size: 15px;
  font-weight: 700;
}

.prayer-updates {
  display: grid;
  gap: 12px;
  margin: 10px 0 0;
  padding: 0 0 0 5px;
  list-style: none;
}

.prayer-update {
  display: grid;
  grid-template-columns: 12px minmax(0, 1fr);
  gap: 8px;
}

.prayer-update__dot {
  width: 8px;
  height: 8px;
  margin-top: 7px;
  border-radius: 50%;
  background: var(--color-accent);
}

.prayer-update header {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.prayer-update header strong {
  color: var(--color-text);
}

.prayer-update p {
  margin-top: 2px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.prayer-card__actions {
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.prayer-card__actions :deep(.van-button) {
  min-width: 116px;
}

.prayer-sheet {
  max-height: 92dvh;
  overflow-y: auto;
  padding: 22px 16px 18px;
}

.prayer-sheet__header {
  padding: 0 30px 12px 4px;
}

.prayer-sheet__header h2,
.prayer-sheet__header p {
  margin: 0;
}

.prayer-sheet__header h2 {
  font-size: 22px;
}

.prayer-sheet__header p {
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.prayer-sheet__form {
  display: grid;
  gap: 10px;
}

.prayer-sheet__error {
  margin: 0;
  padding: 9px 10px;
  border: 1px solid #f0b8b4;
  border-radius: 7px;
  background: #fff6f5;
  text-align: left;
}

.prayer-sheet__form :deep(.van-field) {
  padding-right: 0;
  padding-left: 0;
}

.visibility-picker {
  margin: 4px 0 0;
  padding: 0;
  border: 0;
}

.visibility-picker legend {
  margin-bottom: 8px;
  color: var(--color-text);
  font-size: var(--app-font-size);
  font-weight: 700;
}

.visibility-option {
  display: flex;
  min-height: 58px;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
  padding: 9px 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.visibility-option--active {
  border-color: var(--color-brand);
  background: #f1faf5;
}

.visibility-option > span {
  display: grid;
  gap: 1px;
}

.visibility-option small {
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.35;
}

.prayer-sheet__submit {
  margin-top: 7px;
}

@media (max-width: 360px) {
  .prayer-card {
    padding: 14px 12px;
  }

  .prayer-card h1 {
    font-size: 18px;
  }
}
</style>
