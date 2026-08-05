<script setup lang="ts">
import type {
  ContactDetailResponseDto,
  ContactListResponseDto,
  VisitFollowUpListItemDto,
} from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Search as VanSearch,
} from 'vant';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  getStoredPrimaryPhone,
  hasPrivateContactDetails,
  isMaskedPhone,
  useContactSearch,
  useContactsApi,
} from '@/composables/contacts';
import { formatVisitDate, joinVisitNames, useVisitsApi } from '@/composables/visits';
import { notifyError } from '@/utils/feedback';

type ContactRecord = ContactListResponseDto['items'][number];

interface SearchResult {
  contact: ContactRecord;
  detail: ContactDetailResponseDto | null;
}

const router = useRouter();
const contactsApi = useContactsApi();
const visitsApi = useVisitsApi();
const { query, debouncedQuery } = useContactSearch('', 250);
const results = ref<SearchResult[]>([]);
const searching = ref(false);
const followUps = ref<VisitFollowUpListItemDto[]>([]);
const followUpsLoading = ref(false);
let latestSearch = 0;
const navigationTimers = new Set<number>();

const hasSearch = computed(() => Boolean(debouncedQuery.value));

async function searchContacts(): Promise<void> {
  const keyword = debouncedQuery.value;
  const request = ++latestSearch;
  if (!keyword) {
    results.value = [];
    searching.value = false;
    return;
  }

  searching.value = true;
  try {
    const response = await contactsApi.list({ q: keyword, page: 1, pageSize: 8 });
    const hydrated = await Promise.all(
      response.items.map(async (contact): Promise<SearchResult> => {
        try {
          return { contact, detail: await contactsApi.get(contact.id) };
        } catch {
          return { contact, detail: null };
        }
      }),
    );
    if (request === latestSearch) results.value = hydrated;
  } finally {
    if (request === latestSearch) searching.value = false;
  }
}

async function loadFollowUps(): Promise<void> {
  followUpsLoading.value = true;
  try {
    followUps.value = await visitsApi.followUps();
  } finally {
    followUpsLoading.value = false;
  }
}

function resultGroups(result: SearchResult): string {
  const names = result.detail?.groups.map(({ name }) => name) ?? [];
  return names.length > 0 ? names.join('、') : '未分组';
}

function storedAddress(result: SearchResult): string {
  const detail = result.detail;
  if (!detail || !hasPrivateContactDetails(detail)) return '';
  return [detail.privateProfile?.address, detail.privateProfile?.addressDetail]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ');
}

function resultAddress(result: SearchResult): string {
  return storedAddress(result) || '地址未填写或无权查看';
}

async function resolvePhone(result: SearchResult): Promise<string | null> {
  const stored = getStoredPrimaryPhone(result.detail ?? result.contact);
  if (stored && !isMaskedPhone(stored)) return stored;
  if (!stored) return null;
  return (await contactsApi.reveal(result.contact.id, 'phone')).value;
}

async function callContact(result: SearchResult): Promise<void> {
  try {
    const phone = await resolvePhone(result);
    if (!phone) {
      notifyError('暂无可拨打的电话号码');
      return;
    }
    window.location.href = `tel:${phone.replace(/[^+\d]/g, '')}`;
  } catch {
    return;
  }
}

async function resolveAddress(result: SearchResult): Promise<string> {
  const stored = storedAddress(result);
  if (stored) return stored;
  if (result.detail && hasPrivateContactDetails(result.detail)) return '';

  const address = await contactsApi.reveal(result.contact.id, 'address');
  const addressDetail = await contactsApi.reveal(result.contact.id, 'addressDetail');
  return [address.value, addressDetail.value]
    .filter((part): part is string => Boolean(part?.trim()))
    .join(' ');
}

function scheduleNavigationFallback(uri: string): void {
  const timer = window.setTimeout(() => {
    navigationTimers.delete(timer);
    if (document.visibilityState === 'visible') window.location.href = uri;
  }, 900);
  navigationTimers.add(timer);
}

async function navigateToContact(result: SearchResult): Promise<void> {
  try {
    const address = await resolveAddress(result);
    if (!address) {
      notifyError('暂无可导航的地址');
      return;
    }

    const encodedAddress = encodeURIComponent(address);
    const isApple = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    window.location.href = isApple
      ? `maps://?daddr=${encodedAddress}&dirflg=d`
      : `androidamap://route?sourceApplication=PACAMS&dname=${encodedAddress}&dev=0&t=0`;
    scheduleNavigationFallback(`geo:0,0?q=${encodedAddress}`);
  } catch {
    return;
  }
}

function createVisit(subjectId?: string): void {
  void router.push({
    name: 'mobile-visit-create',
    ...(subjectId ? { query: { subject: subjectId } } : {}),
  });
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

watch(debouncedQuery, () => {
  void searchContacts();
});

onMounted(() => {
  void loadFollowUps().catch(() => undefined);
});

onBeforeUnmount(() => {
  latestSearch += 1;
  navigationTimers.forEach((timer) => window.clearTimeout(timer));
  navigationTimers.clear();
});
</script>

<template>
  <main class="visits-workbench">
    <van-nav-bar title="探访工作台" left-arrow safe-area-inset-top @click-left="goHome">
      <template #right>
        <button
          class="visits-workbench__add"
          type="button"
          aria-label="新建探访记录"
          @click="createVisit()"
        >
          <van-icon name="plus" size="28" />
        </button>
      </template>
    </van-nav-bar>

    <section class="visit-search" aria-labelledby="visit-search-title">
      <h1 id="visit-search-title">先找被探访人</h1>
      <van-search
        v-model="query"
        placeholder="输入姓名、全拼或拼音首字母"
        clearable
        autofocus
        aria-label="搜索被探访人"
      />

      <div v-if="searching" class="visit-search__state">
        <van-loading color="var(--color-brand)" size="30">正在查找联系人</van-loading>
      </div>
      <van-empty
        v-else-if="hasSearch && results.length === 0"
        class="visit-search__state"
        image-size="82"
        description="没有找到联系人"
      />
      <p v-else-if="!hasSearch" class="visit-search__hint">搜索后可直接拨号、导航或记录探访。</p>

      <div v-else class="visit-results">
        <article v-for="result in results" :key="result.contact.id" class="visit-result-card">
          <header>
            <span class="visit-result-card__avatar" aria-hidden="true">
              {{ result.contact.displayName.trim().charAt(0) || '人' }}
            </span>
            <div>
              <h2>{{ result.contact.displayName }}</h2>
              <p>{{ resultGroups(result) }}</p>
            </div>
          </header>
          <p class="visit-result-card__address">
            <van-icon name="location-o" size="22" />
            <span>{{ resultAddress(result) }}</span>
          </p>
          <div class="visit-result-card__actions">
            <button type="button" @click="callContact(result)">
              <van-icon name="phone-o" size="25" />
              <span>拨号</span>
            </button>
            <button type="button" @click="navigateToContact(result)">
              <van-icon name="guide-o" size="25" />
              <span>导航</span>
            </button>
            <button type="button" @click="createVisit(result.contact.id)">
              <van-icon name="records-o" size="25" />
              <span>记一笔</span>
            </button>
          </div>
        </article>
      </div>
    </section>

    <section class="follow-ups" aria-labelledby="follow-ups-title">
      <header class="follow-ups__heading">
        <div>
          <p>持续关怀</p>
          <h2 id="follow-ups-title">待跟进</h2>
        </div>
        <button type="button" :disabled="followUpsLoading" @click="loadFollowUps">
          <van-icon name="replay" size="24" />
          <span>刷新</span>
        </button>
      </header>

      <div v-if="followUpsLoading" class="follow-ups__state">
        <van-loading color="var(--color-brand)" size="30">正在加载待跟进事项</van-loading>
      </div>
      <van-empty
        v-else-if="followUps.length === 0"
        class="follow-ups__state"
        image-size="86"
        description="暂无待跟进事项"
      />
      <div v-else class="follow-up-list">
        <article
          v-for="item in followUps"
          :key="item.visitId"
          class="follow-up-item"
          :class="{ 'follow-up-item--overdue': item.isOverdue }"
        >
          <header>
            <strong>{{ joinVisitNames(item.subjects) }}</strong>
            <span :class="{ 'follow-up-item__date--overdue': item.isOverdue }">
              {{ item.isOverdue ? '已过期 · ' : ''
              }}{{ item.followUpAt ? formatVisitDate(item.followUpAt) : '日期待定' }}
            </span>
          </header>
          <p class="follow-up-item__summary">上次探访：{{ item.summary }}</p>
          <p class="follow-up-item__note">跟进事项：{{ item.followUpNote }}</p>
          <button type="button" @click="createVisit(item.subjects[0]?.personId)">
            记录本次跟进
          </button>
        </article>
      </div>
    </section>
  </main>
</template>

<style scoped>
.visits-workbench {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 28px;
  background: var(--color-canvas);
}

.visits-workbench :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.visits-workbench :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.visits-workbench__add {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.visit-search,
.follow-ups {
  padding: 18px 16px 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.visit-search h1,
.follow-ups h2,
.follow-ups p {
  margin: 0;
}

.visit-search h1,
.follow-ups h2 {
  font-size: 23px;
  line-height: 1.4;
}

.visit-search :deep(.van-search) {
  margin-top: 12px;
  padding: 0;
  background: transparent;
}

.visit-search :deep(.van-search__content) {
  min-height: 54px;
  align-items: center;
  border: 2px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-canvas);
}

.visit-search :deep(.van-field__control),
.visit-search :deep(.van-field__left-icon) {
  font-size: 18px;
}

.visit-search__hint {
  margin: 14px 2px 0;
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-search__state,
.follow-ups__state {
  display: grid;
  min-height: 150px;
  place-items: center;
}

.visit-search__state :deep(.van-loading__text),
.visit-search__state :deep(.van-empty__description),
.follow-ups__state :deep(.van-loading__text),
.follow-ups__state :deep(.van-empty__description) {
  font-size: 18px;
}

.visit-results,
.follow-up-list {
  display: grid;
  gap: 12px;
  margin-top: 14px;
}

.visit-result-card,
.follow-up-item {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.visit-result-card {
  box-shadow: 0 4px 14px rgb(18 84 65 / 8%);
}

.visit-result-card header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.visit-result-card__avatar {
  display: grid;
  width: 52px;
  height: 52px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 22px;
  font-weight: 700;
  place-items: center;
}

.visit-result-card h2,
.visit-result-card p {
  margin: 0;
}

.visit-result-card h2 {
  font-size: 22px;
  line-height: 1.35;
}

.visit-result-card header p {
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-result-card__address {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px !important;
  color: var(--color-text-secondary);
  font-size: 18px;
  line-height: 1.5;
}

.visit-result-card__address :deep(.van-icon) {
  flex: none;
  margin-top: 2px;
}

.visit-result-card__actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}

.visit-result-card__actions button {
  display: flex;
  min-width: 0;
  min-height: 58px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 8px 4px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: #edf8f4;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.visit-result-card__actions button:last-child {
  border-color: var(--color-accent);
  background: #fff6e8;
  color: #8c520d;
}

.follow-ups {
  margin-top: 12px;
  border-top: 1px solid var(--color-border);
}

.follow-ups__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.follow-ups__heading > div > p {
  color: var(--color-text-secondary);
  font-size: 18px;
}

.follow-ups__heading > button {
  display: flex;
  min-height: 48px;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.follow-up-item {
  border-left: 5px solid var(--color-brand);
}

.follow-up-item--overdue {
  border-color: var(--color-danger);
  background: #fff7f7;
}

.follow-up-item header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.follow-up-item header strong {
  font-size: 20px;
}

.follow-up-item header span {
  color: var(--color-text-secondary);
  font-size: 18px;
  text-align: right;
}

.follow-up-item header .follow-up-item__date--overdue {
  color: var(--color-danger);
  font-weight: 700;
}

.follow-up-item__summary,
.follow-up-item__note {
  margin-top: 9px !important;
  font-size: 18px;
  line-height: 1.6;
}

.follow-up-item__note {
  color: var(--color-text-secondary);
}

.follow-up-item > button {
  width: 100%;
  min-height: 50px;
  margin-top: 12px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

@media (max-width: 360px) {
  .visit-result-card__actions button {
    flex-direction: column;
  }

  .follow-up-item header {
    flex-direction: column;
  }

  .follow-up-item header span {
    text-align: left;
  }
}
</style>
