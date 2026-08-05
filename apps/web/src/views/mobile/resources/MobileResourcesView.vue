<script setup lang="ts">
import type {
  ResourceCardDto,
  ResourceLinkDto,
  ResourceListQueryDto,
  ResourceType,
} from '@pacams/shared';
import {
  Button as VanButton,
  Empty as VanEmpty,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Pagination as VanPagination,
} from 'vant';
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  formatResourceDate,
  isSafeExternalUrl,
  RESOURCE_LINK_KIND_LABELS,
  RESOURCE_TYPE_LABELS,
  RESOURCE_TYPE_OPTIONS,
  useResourcesApi,
} from '@/composables/resources';
import { notifyError, notifySuccess } from '@/utils/feedback';

const PAGE_SIZE = 12;

const router = useRouter();
const resourcesApi = useResourcesApi();
const resources = ref<ResourceCardDto[]>([]);
const loading = ref(false);
const typeFilter = ref<ResourceType | ''>('');
const speakerFilter = ref('');
const tagFilter = ref('');
const fromDate = ref('');
const toDate = ref('');
const page = ref(1);
const total = ref(0);
const reportingLinkIds = ref(new Set<string>());
let latestRequest = 0;

function listQuery(): ResourceListQueryDto {
  return {
    page: page.value,
    pageSize: PAGE_SIZE,
    ...(typeFilter.value ? { type: typeFilter.value } : {}),
    ...(speakerFilter.value.trim() ? { speaker: speakerFilter.value.trim() } : {}),
    ...(tagFilter.value.trim() ? { tag: tagFilter.value.trim() } : {}),
    ...(fromDate.value ? { from: fromDate.value } : {}),
    ...(toDate.value ? { to: toDate.value } : {}),
  };
}

async function loadResources(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  try {
    const response = await resourcesApi.list(listQuery());
    if (request !== latestRequest) return;
    resources.value = response.items;
    page.value = response.pagination.page;
    total.value = response.pagination.total;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function applyFilters(): void {
  if (fromDate.value && toDate.value && fromDate.value > toDate.value) {
    notifyError('开始日期不能晚于结束日期');
    return;
  }
  page.value = 1;
  void loadResources();
}

function resetFilters(): void {
  typeFilter.value = '';
  speakerFilter.value = '';
  tagFilter.value = '';
  fromDate.value = '';
  toDate.value = '';
  page.value = 1;
  void loadResources();
}

async function reportBroken(link: ResourceLinkDto): Promise<void> {
  if (link.brokenReportedAt || reportingLinkIds.value.has(link.id)) return;
  reportingLinkIds.value = new Set([...reportingLinkIds.value, link.id]);
  try {
    const report = await resourcesApi.reportBroken(link.id);
    link.brokenReportedAt = report.brokenReportedAt;
    notifySuccess('已报告，管理员会尽快处理');
  } finally {
    const pending = new Set(reportingLinkIds.value);
    pending.delete(link.id);
    reportingLinkIds.value = pending;
  }
}

function linkIcon(kind: ResourceLinkDto['kind']): string {
  return {
    transcript: 'description',
    audio: 'music-o',
    video: 'video-o',
    ebook: 'notes-o',
  }[kind];
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

onMounted(() => {
  void loadResources();
});
</script>

<template>
  <main class="resources-page">
    <van-nav-bar title="属灵资源库" left-arrow safe-area-inset-top @click-left="goHome" />

    <section class="resource-filters" aria-label="资源筛选">
      <label class="resource-filters__type">
        <span>资源类型</span>
        <select v-model="typeFilter">
          <option value="">全部类型</option>
          <option v-for="option in RESOURCE_TYPE_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </label>
      <van-field v-model="speakerFilter" label="讲员/作者" placeholder="输入姓名" clearable />
      <van-field v-model="tagFilter" label="标签" placeholder="输入标签" clearable />
      <div class="resource-filters__dates">
        <label>
          <span>开始日期</span>
          <input v-model="fromDate" type="date" :max="toDate || undefined" />
        </label>
        <label>
          <span>结束日期</span>
          <input v-model="toDate" type="date" :min="fromDate || undefined" />
        </label>
      </div>
      <div class="resource-filters__actions">
        <van-button block plain type="primary" @click="resetFilters">重置</van-button>
        <van-button block type="primary" @click="applyFilters">筛选</van-button>
      </div>
    </section>

    <div v-if="loading" class="resources-state">
      <van-loading color="var(--color-brand)" size="32">正在加载资源</van-loading>
    </div>

    <van-empty
      v-else-if="resources.length === 0"
      class="resources-state"
      image-size="92"
      description="暂无数据"
    />

    <section v-else class="resource-list" aria-label="资源列表">
      <article v-for="resource in resources" :key="resource.id" class="resource-card">
        <header>
          <span>{{ RESOURCE_TYPE_LABELS[resource.resourceType] }}</span>
          <time>{{ formatResourceDate(resource.resourceDate) }}</time>
        </header>
        <h1>{{ resource.title }}</h1>
        <dl>
          <template v-if="resource.speakerAuthor">
            <dt>讲员/作者</dt>
            <dd>{{ resource.speakerAuthor }}</dd>
          </template>
          <template v-if="resource.scripture">
            <dt>经文</dt>
            <dd>{{ resource.scripture }}</dd>
          </template>
        </dl>
        <div v-if="resource.tags.length" class="resource-card__tags" aria-label="资源标签">
          <span v-for="tag in resource.tags" :key="tag">{{ tag }}</span>
        </div>
        <div v-if="resource.links.length" class="resource-card__links">
          <div v-for="link in resource.links" :key="link.id" class="resource-link">
            <a
              v-if="isSafeExternalUrl(link.url)"
              :href="link.url"
              target="_blank"
              rel="noopener noreferrer"
            >
              <van-icon :name="linkIcon(link.kind)" size="22" />
              <span>{{ link.label || RESOURCE_LINK_KIND_LABELS[link.kind] }}</span>
              <van-icon name="share-o" size="18" />
            </a>
            <span v-else class="resource-link__invalid">链接地址无效</span>
            <button
              type="button"
              :disabled="Boolean(link.brokenReportedAt) || reportingLinkIds.has(link.id)"
              @click="reportBroken(link)"
            >
              {{ link.brokenReportedAt ? '已报告' : '链接失效？报告' }}
            </button>
          </div>
        </div>
        <p v-else class="resource-card__no-links">暂无可用链接</p>
      </article>
    </section>

    <van-pagination
      v-if="total > PAGE_SIZE"
      v-model="page"
      class="resources-pagination"
      :total-items="total"
      :items-per-page="PAGE_SIZE"
      :show-page-size="3"
      force-ellipses
      @change="loadResources"
    />
  </main>
</template>

<style scoped>
.resources-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 28px;
  background: var(--color-canvas);
}

.resources-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.resources-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.resource-filters {
  padding: 14px 16px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.resource-filters :deep(.van-cell) {
  padding: 10px 0;
  font-size: 18px;
}

.resource-filters :deep(.van-field__label) {
  width: 96px;
  color: var(--color-text-secondary);
}

.resource-filters__type,
.resource-filters__dates label {
  display: grid;
  align-items: center;
  color: var(--color-text-secondary);
  font-size: 18px;
}

.resource-filters__type {
  grid-template-columns: 96px 1fr;
  min-height: 48px;
  border-bottom: 1px solid #ebedf0;
}

.resource-filters select,
.resource-filters input {
  min-width: 0;
  min-height: 44px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: #ffffff;
  color: var(--color-text);
  font: inherit;
}

.resource-filters select {
  padding: 0 10px;
}

.resource-filters__dates {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 12px;
}

.resource-filters__dates label {
  gap: 6px;
}

.resource-filters__dates input {
  width: 100%;
  padding: 0 7px;
}

.resource-filters__actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 14px;
}

.resource-filters__actions :deep(.van-button) {
  min-height: 48px;
  font-size: 18px;
}

.resources-state {
  display: grid;
  min-height: 320px;
  place-items: center;
}

.resources-state :deep(.van-loading__text),
.resources-state :deep(.van-empty__description) {
  font-size: 18px;
}

.resource-list {
  display: grid;
  gap: 12px;
  padding: 14px 12px;
}

.resource-card {
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.resource-card > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--color-text-secondary);
  font-size: 16px;
}

.resource-card > header > span {
  padding: 3px 8px;
  border-radius: 5px;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
}

.resource-card h1 {
  margin: 12px 0 10px;
  font-size: 22px;
  line-height: 1.45;
}

.resource-card dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 7px 12px;
  margin: 0;
  font-size: 18px;
}

.resource-card dt {
  color: var(--color-text-secondary);
}

.resource-card dd {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.resource-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 12px;
}

.resource-card__tags span {
  padding: 3px 8px;
  border-radius: 5px;
  background: #f1f3f2;
  color: var(--color-text-secondary);
  font-size: 16px;
}

.resource-card__links {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}

.resource-link {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.resource-link a,
.resource-link__invalid {
  display: flex;
  min-width: 0;
  min-height: 48px;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  border: 1px solid var(--color-brand);
  border-radius: 7px;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
  text-decoration: none;
}

.resource-link a span {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}

.resource-link__invalid {
  border-color: var(--color-border);
  color: var(--color-text-secondary);
}

.resource-link button {
  min-height: 48px;
  padding: 6px 9px;
  border: 1px solid #c7902d;
  border-radius: 7px;
  background: #fff8e8;
  color: #855b11;
  font-size: 15px;
}

.resource-link button:disabled {
  border-color: var(--color-border);
  background: #f5f5f5;
  color: var(--color-text-secondary);
}

.resource-card__no-links {
  margin: 14px 0 0;
  color: var(--color-text-secondary);
  font-size: 17px;
}

.resources-pagination {
  margin: 4px 12px 0;
}

@media (max-width: 360px) {
  .resource-filters__dates,
  .resource-link {
    grid-template-columns: 1fr;
  }

  .resource-link button {
    width: 100%;
  }
}
</style>
