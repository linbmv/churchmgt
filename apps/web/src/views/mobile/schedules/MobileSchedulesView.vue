<script setup lang="ts">
import type { CreateSwapRequestDto } from '@pacams/shared';
import {
  Button as VanButton,
  Empty as VanEmpty,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Popup as VanPopup,
  PullRefresh as VanPullRefresh,
  Tab as VanTab,
  Tabs as VanTabs,
  Tag as VanTag,
  showConfirmDialog,
} from 'vant';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  formatScheduleDate,
  schedulePersonName,
  scheduleStatusLabel,
  serviceTypeLabel,
  startOfWeek,
  type MyScheduleResponseDto,
  type ScheduleConflictDto,
  type ServiceScheduleDto,
  type SwapRequestDto,
  shiftWeek,
  useSchedulesApi,
  weekRange,
} from '@/composables/schedules';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

type WeekKey = 'current' | 'next';
type MobileScheduleTab = WeekKey | 'swaps';

const router = useRouter();
const authStore = useAuthStore();
const schedulesApi = useSchedulesApi();
const activeTab = ref<MobileScheduleTab>('current');
const loading = ref(false);
const refreshing = ref(false);
const requestPopupOpen = ref(false);
const selectedSchedule = ref<ServiceScheduleDto | null>(null);
const submittingSwap = ref(false);
const resolvingRequestId = ref<string | null>(null);
const swapLoadFailed = ref(false);
const swapRequests = ref<SwapRequestDto[]>([]);
const latestRequest = ref(0);

const weekStarts: Record<WeekKey, Date> = {
  current: startOfWeek(new Date()),
  next: shiftWeek(startOfWeek(new Date()), 1),
};
const weekData = reactive<Record<WeekKey, MyScheduleResponseDto | null>>({
  current: null,
  next: null,
});
const weekLoadFailed = reactive<Record<WeekKey, boolean>>({
  current: false,
  next: false,
});
const swapForm = reactive({ reason: '' });

const activeWeek = computed<WeekKey>(() => (activeTab.value === 'next' ? 'next' : 'current'));
const activeWeekData = computed(() => weekData[activeWeek.value]);
const activeWeekItems = computed(() => activeWeekData.value?.items ?? []);
const incomingRequests = computed(() =>
  swapRequests.value.filter((request) => canResolveRequest(request)),
);
const outgoingRequests = computed(() => {
  const userId = authStore.user?.id;
  return swapRequests.value.filter((request) => Boolean(userId && request.requesterId === userId));
});
const pendingRequestCount = computed(
  () =>
    incomingRequests.value.length +
    outgoingRequests.value.filter((item) => item.status === 'pending').length,
);

function isConflict(
  schedule: ServiceScheduleDto,
  conflicts: readonly ScheduleConflictDto[],
): boolean {
  return Boolean(
    schedule.hasConflict ||
    schedule.conflictScheduleIds?.length ||
    conflicts.some((conflict) => conflict.scheduleIds.includes(schedule.id)),
  );
}

function statusTagType(status: ServiceScheduleDto['status']): 'primary' | 'success' | 'warning' {
  if (status === 'confirmed') return 'success';
  if (status === 'swapped') return 'warning';
  return 'primary';
}

function swapStatusType(
  status: SwapRequestDto['status'],
): 'primary' | 'success' | 'warning' | 'danger' {
  if (status === 'approved') return 'success';
  if (status === 'rejected') return 'danger';
  return 'warning';
}

function scheduleTitle(schedule: ServiceScheduleDto): string {
  return `${formatScheduleDate(schedule.date)} · ${serviceTypeLabel(schedule.serviceType)}`;
}

function requestScheduleTitle(request: SwapRequestDto): string {
  if (request.schedule) {
    return `${formatScheduleDate(request.schedule.date)} · ${serviceTypeLabel(request.schedule.serviceType)} · ${request.schedule.position}`;
  }
  return '排班详情未随响应返回';
}

function requestName(request: SwapRequestDto): string {
  return request.requesterName ?? '一位同工';
}

function requestTargetLabel(request: SwapRequestDto): string {
  return request.targetName ?? (request.targetId ? '指定同工' : '开放申请');
}

function canResolveRequest(request: SwapRequestDto): boolean {
  if (request.status !== 'pending') return false;
  const userId = authStore.user?.id;
  if (!userId || request.requesterId === userId) return false;
  if (request.canResolve !== undefined) return request.canResolve;
  return !request.targetId || request.targetId === userId;
}

function hasPendingRequest(scheduleId: string): boolean {
  const userId = authStore.user?.id;
  return swapRequests.value.some(
    (request) =>
      request.scheduleId === scheduleId &&
      request.status === 'pending' &&
      Boolean(userId && request.requesterId === userId),
  );
}

function openSwapRequest(schedule: ServiceScheduleDto): void {
  if (hasPendingRequest(schedule.id)) {
    notifyError('这项服侍已有待处理的换班申请');
    return;
  }
  selectedSchedule.value = schedule;
  swapForm.reason = '';
  requestPopupOpen.value = true;
}

function closeSwapRequest(): void {
  if (!submittingSwap.value) requestPopupOpen.value = false;
}

async function submitSwapRequest(): Promise<void> {
  const schedule = selectedSchedule.value;
  if (!schedule || submittingSwap.value) return;

  const input: CreateSwapRequestDto = { scheduleId: schedule.id };
  const reason = swapForm.reason.trim();
  if (reason) input.reason = reason;

  submittingSwap.value = true;
  try {
    await schedulesApi.createSwapRequest(input);
    requestPopupOpen.value = false;
    notifySuccess('换班申请已提交');
    await loadSchedules();
  } catch {
    // Keep the form open so the user can correct or retry after a real API error.
  } finally {
    submittingSwap.value = false;
  }
}

async function resolveRequest(
  request: SwapRequestDto,
  status: 'approved' | 'rejected',
): Promise<void> {
  if (!canResolveRequest(request) || resolvingRequestId.value) return;

  try {
    await showConfirmDialog({
      title: status === 'approved' ? '同意换班申请？' : '拒绝换班申请？',
      message: `${requestName(request)} · ${requestScheduleTitle(request)}`,
      confirmButtonText: status === 'approved' ? '同意' : '拒绝',
      cancelButtonText: '取消',
      confirmButtonColor: status === 'approved' ? 'var(--color-brand)' : 'var(--color-danger)',
    });
  } catch {
    return;
  }

  resolvingRequestId.value = request.id;
  try {
    await schedulesApi.resolveSwapRequest(request.id, { status });
    notifySuccess(status === 'approved' ? '换班申请已同意' : '换班申请已拒绝');
    await loadSchedules();
  } catch {
    // Do not change the request locally when the server rejects the decision.
  } finally {
    resolvingRequestId.value = null;
  }
}

async function loadSchedules(): Promise<void> {
  const requestId = ++latestRequest.value;
  loading.value = true;
  const [currentResult, nextResult, swapsResult] = await Promise.allSettled([
    schedulesApi.listMine(weekRange(weekStarts.current), { showError: false }),
    schedulesApi.listMine(weekRange(weekStarts.next), { showError: false }),
    schedulesApi.listSwapRequests({}, { showError: false }),
  ]);

  if (requestId !== latestRequest.value) return;

  if (currentResult.status === 'fulfilled') {
    weekData.current = currentResult.value;
    weekLoadFailed.current = false;
  } else {
    weekData.current = null;
    weekLoadFailed.current = true;
  }
  if (nextResult.status === 'fulfilled') {
    weekData.next = nextResult.value;
    weekLoadFailed.next = false;
  } else {
    weekData.next = null;
    weekLoadFailed.next = true;
  }
  if (swapsResult.status === 'fulfilled') {
    swapRequests.value = swapsResult.value;
    swapLoadFailed.value = false;
  } else {
    swapRequests.value = [];
    swapLoadFailed.value = true;
  }
  loading.value = false;
}

async function refresh(): Promise<void> {
  refreshing.value = true;
  try {
    await loadSchedules();
  } finally {
    refreshing.value = false;
  }
}

function retryActiveWeek(): void {
  void loadSchedules();
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

onMounted(() => {
  void loadSchedules();
});
</script>

<template>
  <main class="mobile-schedules">
    <van-nav-bar title="我的服侍" left-arrow safe-area-inset-top @click-left="goHome">
      <template #right>
        <button
          class="mobile-schedules__refresh"
          type="button"
          aria-label="刷新我的服侍"
          :disabled="loading || refreshing"
          @click="refresh"
        >
          <van-icon name="replay" size="24" />
        </button>
      </template>
    </van-nav-bar>

    <van-tabs v-model:active="activeTab" class="mobile-schedules__tabs" sticky>
      <van-tab name="current" :title="`本周 ${weekData.current?.items.length ?? ''}`" />
      <van-tab name="next" :title="`下周 ${weekData.next?.items.length ?? ''}`" />
      <van-tab name="swaps" :title="`换班 ${pendingRequestCount || ''}`" />
    </van-tabs>

    <van-pull-refresh v-model="refreshing" class="mobile-schedules__content" @refresh="refresh">
      <div v-if="loading && !refreshing" class="mobile-schedules__state">
        <van-loading color="var(--color-brand)" size="32">正在加载我的服侍</van-loading>
      </div>

      <template v-else-if="activeTab === 'swaps'">
        <div v-if="swapLoadFailed" class="mobile-schedules__state">
          <van-empty image-size="92" description="换班申请加载失败">
            <van-button type="primary" plain @click="retryActiveWeek">重新加载</van-button>
          </van-empty>
        </div>

        <div v-else class="swap-workbench">
          <section class="swap-section" aria-labelledby="incoming-swaps-title">
            <header class="swap-section__header">
              <h1 id="incoming-swaps-title">待我确认</h1>
              <span>{{ incomingRequests.length }} 项</span>
            </header>
            <van-empty
              v-if="incomingRequests.length === 0"
              class="swap-section__empty"
              image-size="72"
              description="暂无待确认申请"
            />
            <div v-else class="swap-list">
              <article v-for="request in incomingRequests" :key="request.id" class="swap-card">
                <div class="swap-card__heading">
                  <strong>{{ requestName(request) }}申请换班</strong>
                  <van-tag :type="swapStatusType(request.status)">
                    {{ requestTargetLabel(request) }}
                  </van-tag>
                </div>
                <p>{{ requestScheduleTitle(request) }}</p>
                <p v-if="request.reason" class="swap-card__reason">原因：{{ request.reason }}</p>
                <div class="swap-card__actions">
                  <van-button
                    size="small"
                    plain
                    type="danger"
                    :loading="resolvingRequestId === request.id"
                    @click="resolveRequest(request, 'rejected')"
                  >
                    拒绝
                  </van-button>
                  <van-button
                    size="small"
                    type="primary"
                    :loading="resolvingRequestId === request.id"
                    @click="resolveRequest(request, 'approved')"
                  >
                    同意
                  </van-button>
                </div>
              </article>
            </div>
          </section>

          <section class="swap-section" aria-labelledby="outgoing-swaps-title">
            <header class="swap-section__header">
              <h1 id="outgoing-swaps-title">我的申请</h1>
              <span>{{ outgoingRequests.length }} 项</span>
            </header>
            <van-empty
              v-if="outgoingRequests.length === 0"
              class="swap-section__empty"
              image-size="72"
              description="暂无换班申请"
            />
            <div v-else class="swap-list">
              <article v-for="request in outgoingRequests" :key="request.id" class="swap-card">
                <div class="swap-card__heading">
                  <strong>{{ requestScheduleTitle(request) }}</strong>
                  <van-tag :type="swapStatusType(request.status)">
                    {{
                      request.status === 'pending'
                        ? '等待确认'
                        : request.status === 'approved'
                          ? '已同意'
                          : '已拒绝'
                    }}
                  </van-tag>
                </div>
                <p>申请对象：{{ requestTargetLabel(request) }}</p>
                <p v-if="request.reason" class="swap-card__reason">原因：{{ request.reason }}</p>
              </article>
            </div>
          </section>
        </div>
      </template>

      <template v-else>
        <div v-if="weekLoadFailed[activeWeek]" class="mobile-schedules__state">
          <van-empty
            image-size="92"
            :description="activeWeek === 'current' ? '本周服侍加载失败' : '下周服侍加载失败'"
          >
            <van-button type="primary" plain @click="retryActiveWeek">重新加载</van-button>
          </van-empty>
        </div>

        <div v-else-if="activeWeekItems.length === 0" class="mobile-schedules__state">
          <van-empty
            image-size="92"
            :description="activeWeek === 'current' ? '本周暂无服侍安排' : '下周暂无服侍安排'"
          />
        </div>

        <section
          v-else
          class="my-schedule-list"
          :aria-label="activeWeek === 'current' ? '本周服侍列表' : '下周服侍列表'"
        >
          <article
            v-for="schedule in activeWeekItems"
            :key="schedule.id"
            class="my-schedule-card"
            :class="{
              'my-schedule-card--conflict': isConflict(schedule, activeWeekData?.conflicts ?? []),
            }"
          >
            <div class="my-schedule-card__heading">
              <div>
                <span class="my-schedule-card__date">{{ scheduleTitle(schedule) }}</span>
                <h1>{{ schedule.position }}</h1>
              </div>
              <van-tag :type="statusTagType(schedule.status)">
                {{ scheduleStatusLabel(schedule.status) }}
              </van-tag>
            </div>
            <p v-if="schedulePersonName(schedule)" class="my-schedule-card__person">
              {{ schedulePersonName(schedule) }}
            </p>
            <p v-if="schedule.notes" class="my-schedule-card__notes">{{ schedule.notes }}</p>
            <p
              v-if="isConflict(schedule, activeWeekData?.conflicts ?? [])"
              class="my-schedule-card__conflict"
            >
              <van-icon name="warning-o" size="16" />
              这项服侍存在时间冲突，请先联系排班负责人。
            </p>
            <van-button
              v-if="schedule.status !== 'swapped' && !hasPendingRequest(schedule.id)"
              class="my-schedule-card__swap"
              size="small"
              plain
              type="primary"
              @click="openSwapRequest(schedule)"
            >
              申请换班
            </van-button>
            <span v-else-if="hasPendingRequest(schedule.id)" class="my-schedule-card__pending">
              换班申请处理中
            </span>
          </article>
        </section>
      </template>
    </van-pull-refresh>

    <van-popup
      v-model:show="requestPopupOpen"
      class="swap-popup"
      position="bottom"
      round
      :closeable="!submittingSwap"
      :close-on-click-overlay="!submittingSwap"
      @click-overlay="closeSwapRequest"
    >
      <header class="swap-popup__header">
        <h1>申请换班</h1>
        <p v-if="selectedSchedule">
          {{ scheduleTitle(selectedSchedule) }} · {{ selectedSchedule.position }}
        </p>
      </header>
      <van-field
        v-model="swapForm.reason"
        label="原因"
        type="textarea"
        rows="4"
        maxlength="200"
        show-word-limit
        placeholder="可填写需要换班的原因"
      />
      <van-button
        class="swap-popup__submit"
        block
        type="primary"
        :loading="submittingSwap"
        @click="submitSwapRequest"
      >
        提交申请
      </van-button>
    </van-popup>
  </main>
</template>

<style scoped>
.mobile-schedules {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
  flex-direction: column;
}

.mobile-schedules :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-schedules :deep(.van-nav-bar__title),
.mobile-schedules__tabs :deep(.van-tab) {
  font-size: var(--app-font-size);
}

.mobile-schedules__refresh {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.mobile-schedules__refresh:disabled {
  opacity: 0.45;
}

.mobile-schedules__tabs {
  --van-tabs-bottom-bar-color: var(--color-brand);
  --van-tab-active-text-color: var(--color-brand-active);
}

.mobile-schedules__content {
  min-height: 0;
  flex: 1;
}

.mobile-schedules__state {
  display: grid;
  min-height: 360px;
  padding: 20px 12px;
  place-items: center;
}

.my-schedule-list,
.swap-workbench {
  display: grid;
  gap: 12px;
  padding: 14px 12px 30px;
}

.my-schedule-card,
.swap-card {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.my-schedule-card--conflict {
  border-color: #e19a9f;
  background: #fff8f8;
}

.my-schedule-card__heading,
.swap-card__heading,
.swap-card__actions,
.swap-section__header {
  display: flex;
  align-items: center;
}

.my-schedule-card__heading,
.swap-card__heading,
.swap-section__header {
  justify-content: space-between;
  gap: 12px;
}

.my-schedule-card__date {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.my-schedule-card h1,
.swap-card p,
.swap-card strong,
.swap-section__header h1,
.swap-section__header span {
  margin: 0;
}

.my-schedule-card h1 {
  margin-top: 4px;
  font-size: 20px;
  line-height: 1.35;
}

.my-schedule-card__person,
.my-schedule-card__notes,
.swap-card p {
  margin-top: 10px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

.my-schedule-card__person {
  color: var(--color-text);
  font-weight: 600;
}

.my-schedule-card__conflict {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 12px 0 0;
  color: var(--color-danger);
  font-size: 14px;
  line-height: 1.45;
}

.my-schedule-card__swap {
  margin-top: 14px;
}

.my-schedule-card__pending {
  display: inline-block;
  margin-top: 14px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.swap-section {
  padding: 4px 0;
}

.swap-section + .swap-section {
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
}

.swap-section__header {
  padding: 0 4px 8px;
}

.swap-section__header h1 {
  font-size: 18px;
}

.swap-section__header span {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.swap-section__empty {
  padding: 12px 0 18px;
}

.swap-list {
  display: grid;
  gap: 10px;
}

.swap-card__heading strong {
  min-width: 0;
  overflow-wrap: anywhere;
  line-height: 1.4;
}

.swap-card__reason {
  overflow-wrap: anywhere;
}

.swap-card__actions {
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

.swap-popup {
  padding: 20px 16px 28px;
}

.swap-popup__header h1,
.swap-popup__header p {
  margin: 0;
}

.swap-popup__header {
  padding: 0 34px 12px 4px;
}

.swap-popup__header h1 {
  font-size: 19px;
}

.swap-popup__header p {
  margin-top: 5px;
  color: var(--color-text-secondary);
  font-size: 14px;
  line-height: 1.45;
}

.swap-popup__submit {
  margin-top: 16px;
}
</style>
