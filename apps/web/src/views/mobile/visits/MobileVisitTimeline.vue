<script setup lang="ts">
import type { VisitDto } from '@pacams/shared';
import {
  Button as VanButton,
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
} from 'vant';
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ApiError } from '@/api/client';
import { formatVisitDate, joinVisitNames, useVisitsApi } from '@/composables/visits';

const props = defineProps<{
  personId: string;
  personName: string;
}>();

const router = useRouter();
const visitsApi = useVisitsApi();
const visits = ref<VisitDto[]>([]);
const loading = ref(false);
const forbidden = ref(false);
const failed = ref(false);
let latestRequest = 0;

async function loadVisits(): Promise<void> {
  if (!props.personId) return;
  const request = ++latestRequest;
  loading.value = true;
  forbidden.value = false;
  failed.value = false;
  try {
    const response = await visitsApi.list({ person: props.personId }, false);
    if (request === latestRequest) visits.value = response;
  } catch (error) {
    if (request !== latestRequest) return;
    visits.value = [];
    forbidden.value = error instanceof ApiError && error.status === 403;
    failed.value = !forbidden.value;
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function createVisit(): void {
  void router.push({
    name: 'mobile-visit-create',
    query: { subject: props.personId, from: 'contact' },
  });
}

watch(
  () => props.personId,
  () => {
    void loadVisits();
  },
  { immediate: true },
);
</script>

<template>
  <section class="visit-timeline" :aria-label="`${personName}的探访记录`">
    <header class="visit-timeline__header">
      <div>
        <h2>探访时间线</h2>
        <span v-if="!loading && !forbidden">共 {{ visits.length }} 条记录</span>
      </div>
      <button type="button" @click="createVisit">
        <van-icon name="plus" size="24" />
        记一笔
      </button>
    </header>

    <div v-if="loading" class="visit-timeline__state">
      <van-loading color="var(--color-brand)" size="30">正在加载探访记录</van-loading>
    </div>

    <div v-else-if="forbidden" class="visit-timeline__permission" role="status">
      <van-icon name="closed-eye" size="34" />
      <strong>无权限查看探访记录</strong>
      <p>探访内容仅对参与探访的人和管理员开放。</p>
    </div>

    <div v-else-if="failed" class="visit-timeline__state">
      <van-empty image-size="82" description="探访记录加载失败">
        <van-button plain type="primary" @click="loadVisits">重新加载</van-button>
      </van-empty>
    </div>

    <van-empty
      v-else-if="visits.length === 0"
      class="visit-timeline__state"
      image-size="88"
      description="暂无可查看的探访记录"
    />

    <div v-else class="visit-timeline__list">
      <article v-for="visit in visits" :key="visit.id" class="visit-timeline__item">
        <span class="visit-timeline__marker" aria-hidden="true"></span>
        <div class="visit-timeline__content">
          <header>
            <strong>{{ formatVisitDate(visit.occurredAt) }}</strong>
            <span>{{ joinVisitNames(visit.workers) }}</span>
          </header>
          <p>{{ visit.summary }}</p>
          <div v-if="visit.tags.length" class="visit-timeline__tags" aria-label="探访标签">
            <span v-for="tag in visit.tags" :key="tag">{{ tag }}</span>
          </div>
          <p v-if="visit.subjects.length > 1" class="visit-timeline__subjects">
            一同被探访：{{ joinVisitNames(visit.subjects) }}
          </p>
          <div v-if="visit.followUpNote" class="visit-timeline__follow-up">
            <strong>待跟进</strong>
            <span>{{ visit.followUpAt ? formatVisitDate(visit.followUpAt) : '日期待定' }}</span>
            <p>{{ visit.followUpNote }}</p>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.visit-timeline {
  min-height: 280px;
  padding: 18px 16px 28px;
  background: var(--color-surface);
}

.visit-timeline__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.visit-timeline__header h2,
.visit-timeline__header p {
  margin: 0;
}

.visit-timeline__header h2 {
  font-size: 22px;
}

.visit-timeline__header span {
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-timeline__header button {
  display: flex;
  min-height: 48px;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: #edf8f4;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.visit-timeline__state,
.visit-timeline__permission {
  display: grid;
  min-height: 230px;
  place-items: center;
}

.visit-timeline__state :deep(.van-loading__text),
.visit-timeline__state :deep(.van-empty__description),
.visit-timeline__state :deep(.van-button) {
  font-size: 18px;
}

.visit-timeline__state :deep(.van-button) {
  min-height: 48px;
}

.visit-timeline__permission {
  align-content: center;
  gap: 7px;
  color: var(--color-text-secondary);
  text-align: center;
}

.visit-timeline__permission strong {
  color: var(--color-text);
  font-size: 20px;
}

.visit-timeline__permission p {
  max-width: 300px;
  margin: 0;
  font-size: 18px;
}

.visit-timeline__list {
  margin-top: 18px;
}

.visit-timeline__item {
  position: relative;
  padding: 0 0 18px 28px;
  border-left: 2px solid #bfd8cf;
}

.visit-timeline__item:last-child {
  padding-bottom: 0;
  border-left-color: transparent;
}

.visit-timeline__marker {
  position: absolute;
  top: 4px;
  left: -8px;
  width: 14px;
  height: 14px;
  border: 3px solid var(--color-surface);
  border-radius: 50%;
  background: var(--color-brand);
  box-shadow: 0 0 0 2px var(--color-brand);
}

.visit-timeline__content {
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
}

.visit-timeline__content > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.visit-timeline__content > header strong,
.visit-timeline__content > header span {
  font-size: 18px;
}

.visit-timeline__content > header span {
  color: var(--color-text-secondary);
  text-align: right;
}

.visit-timeline__content > p {
  margin: 10px 0 0;
  font-size: 18px;
  line-height: 1.65;
  white-space: pre-wrap;
}

.visit-timeline__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 11px;
}

.visit-timeline__tags span {
  min-height: 36px;
  padding: 3px 9px;
  border-radius: 6px;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 18px;
}

.visit-timeline__subjects {
  color: var(--color-text-secondary);
}

.visit-timeline__follow-up {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 3px 10px;
  margin-top: 12px;
  padding: 11px 12px;
  border-left: 4px solid var(--color-accent);
  border-radius: 6px;
  background: #fff7e9;
  font-size: 18px;
}

.visit-timeline__follow-up > span {
  text-align: right;
}

.visit-timeline__follow-up p {
  grid-column: 1 / -1;
  margin: 0;
  line-height: 1.6;
}

@media (max-width: 360px) {
  .visit-timeline__content > header {
    flex-direction: column;
  }

  .visit-timeline__content > header span {
    text-align: left;
  }
}
</style>
