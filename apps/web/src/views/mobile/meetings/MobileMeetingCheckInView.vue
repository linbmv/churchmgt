<script setup lang="ts">
import { AttendanceMethod, type MeetingRosterRowDto } from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  showConfirmDialog,
} from 'vant';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { sortMeetingRows, useDeferredCheckIn } from '@/composables/meetings';
import { useMeetingsStore } from '@/stores/meetings';

import MeetingRosterVirtualList from './MeetingRosterVirtualList.vue';

type AttendanceView = 'unsigned' | 'signed';

const route = useRoute();
const router = useRouter();
const meetingsStore = useMeetingsStore();
const meetingId = computed(() => String(route.params.id ?? ''));
const selectedGroup = ref<string | null>(null);
const attendanceView = ref<AttendanceView>('unsigned');
const proxyMode = ref(false);
const groupNames = computed<Record<string, string>>(() =>
  Object.fromEntries(meetingsStore.flatGroups.map((group) => [group.id, group.name])),
);
const allRows = computed(() => meetingsStore.roster?.rows ?? []);
const visibleGroups = computed(() => {
  const ids = new Set(allRows.value.flatMap((row) => row.groupIds));
  return meetingsStore.flatGroups.filter((group) => ids.has(group.id));
});

const { latestPending, pendingIds, schedule, undo, undoSeconds } = useDeferredCheckIn(meetingId);

function isSigned(row: MeetingRosterRowDto): boolean {
  return (
    row.attendanceStatus === 'present' ||
    row.attendanceStatus === 'leave' ||
    pendingIds.value.has(row.personId)
  );
}

const signedCount = computed(() => allRows.value.filter(isSigned).length);
const unsignedCount = computed(() => Math.max(0, allRows.value.length - signedCount.value));
const filteredRows = computed(() =>
  sortMeetingRows(
    allRows.value.filter((row) => {
      if (selectedGroup.value && !row.groupIds.includes(selectedGroup.value)) return false;
      return attendanceView.value === 'signed' ? isSigned(row) : !isSigned(row);
    }),
  ),
);

function goBack(): void {
  void router.push({ name: 'mobile-meeting-detail', params: { id: meetingId.value } });
}

async function selectPerson(row: MeetingRosterRowDto): Promise<void> {
  if (pendingIds.value.has(row.personId)) {
    undo(row.personId);
    return;
  }

  if (proxyMode.value) {
    try {
      await showConfirmDialog({
        title: '确认代签人',
        message: `代签人：${row.displayName}\n系统将同时记录实际操作账号。`,
        confirmButtonText: '确认代签',
        cancelButtonText: '取消',
        confirmButtonColor: 'var(--color-brand)',
      });
    } catch {
      return;
    }
  }

  schedule(row, proxyMode.value ? AttendanceMethod.Proxy : AttendanceMethod.RollCall);
}

watch(
  meetingId,
  (id) => {
    if (!id) return;
    void Promise.all([
      meetingsStore.loadRoster(id),
      meetingsStore.loadGroups().catch(() => undefined),
    ]).catch(() => undefined);
  },
  { immediate: true },
);
</script>

<template>
  <main class="roll-call-page">
    <van-nav-bar title="点名签到" left-arrow safe-area-inset-top @click-left="goBack">
      <template #right>
        <button
          class="roll-call-page__proxy-toggle"
          :class="{ 'roll-call-page__proxy-toggle--active': proxyMode }"
          type="button"
          :aria-pressed="proxyMode"
          @click="proxyMode = !proxyMode"
        >
          代签
        </button>
      </template>
    </van-nav-bar>

    <section class="roll-call-summary" aria-label="签到概况">
      <div>
        <span>应到</span>
        <strong>{{ allRows.length }}</strong>
      </div>
      <div>
        <span>已签</span>
        <strong>{{ signedCount }}</strong>
      </div>
      <div>
        <span>未签</span>
        <strong>{{ unsignedCount }}</strong>
      </div>
      <p v-if="proxyMode"><van-icon name="friends-o" /> 代签模式：请在名单中选择“代签人”</p>
    </section>

    <section class="roll-call-filters" aria-label="名单筛选">
      <div class="roll-call-filters__groups" role="group" aria-label="小组筛选">
        <button
          class="filter-chip"
          :class="{ 'filter-chip--active': selectedGroup === null }"
          type="button"
          :aria-pressed="selectedGroup === null"
          @click="selectedGroup = null"
        >
          全部小组
        </button>
        <button
          v-for="group in visibleGroups"
          :key="group.id"
          class="filter-chip"
          :class="{ 'filter-chip--active': selectedGroup === group.id }"
          type="button"
          :aria-pressed="selectedGroup === group.id"
          @click="selectedGroup = group.id"
        >
          {{ group.name }}
        </button>
      </div>
      <div class="attendance-switch" role="group" aria-label="签到状态">
        <button
          type="button"
          :class="{ 'attendance-switch__active': attendanceView === 'unsigned' }"
          :aria-pressed="attendanceView === 'unsigned'"
          @click="attendanceView = 'unsigned'"
        >
          未签 {{ unsignedCount }}
        </button>
        <button
          type="button"
          :class="{ 'attendance-switch__active': attendanceView === 'signed' }"
          :aria-pressed="attendanceView === 'signed'"
          @click="attendanceView = 'signed'"
        >
          已签 {{ signedCount }}
        </button>
      </div>
    </section>

    <div v-if="meetingsStore.rosterLoading" class="roll-call-page__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载签到名单</van-loading>
    </div>
    <van-empty
      v-else-if="filteredRows.length === 0"
      class="roll-call-page__empty"
      image-size="88"
      :description="attendanceView === 'unsigned' ? '当前筛选下已全部签到' : '暂无已签到人员'"
    />
    <meeting-roster-virtual-list
      v-else
      :rows="filteredRows"
      :group-names="groupNames"
      :pending-ids="pendingIds"
      @select="selectPerson"
    />

    <aside v-if="latestPending" class="undo-bar" aria-live="assertive">
      <span>
        <strong>{{ latestPending.displayName }}</strong>
        已勾选，{{ undoSeconds }} 秒后保存
      </span>
      <button type="button" @click="undo()">撤销</button>
    </aside>
  </main>
</template>

<style scoped>
.roll-call-page {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-canvas);
  flex-direction: column;
}

.roll-call-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.roll-call-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.roll-call-page__proxy-toggle {
  min-width: 58px;
  min-height: 44px;
  border: 1px solid var(--color-brand);
  border-radius: 7px;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 16px;
  font-weight: 700;
}

.roll-call-page__proxy-toggle--active {
  background: var(--color-brand);
  color: #ffffff;
}

.roll-call-summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
  background: #edf8f4;
}

.roll-call-summary div {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 6px;
}

.roll-call-summary span {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.roll-call-summary strong {
  color: var(--color-brand-active);
  font-size: 23px;
}

.roll-call-summary p {
  grid-column: 1 / -1;
  margin: 7px 0 0;
  padding: 7px 9px;
  border-radius: 6px;
  background: #fff1d9;
  color: #7b430b;
  font-size: 14px;
  text-align: center;
}

.roll-call-filters {
  padding: 9px 12px 10px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.roll-call-filters__groups {
  display: flex;
  overflow-x: auto;
  gap: 8px;
  padding-bottom: 3px;
  scrollbar-width: none;
}

.roll-call-filters__groups::-webkit-scrollbar {
  display: none;
}

.filter-chip {
  min-width: max-content;
  min-height: 44px;
  padding: 7px 12px;
  border: 1px solid var(--color-border);
  border-radius: 7px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 15px;
}

.filter-chip--active {
  border-color: var(--color-brand);
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
}

.attendance-switch {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 4px;
  margin-top: 9px;
  padding: 3px;
  border-radius: 8px;
  background: #edf0ef;
}

.attendance-switch button {
  min-height: 45px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-secondary);
  font-weight: 700;
}

.attendance-switch .attendance-switch__active {
  background: #ffffff;
  box-shadow: 0 2px 7px rgb(31 41 55 / 12%);
  color: var(--color-brand-active);
}

.roll-call-page__loading,
.roll-call-page__empty {
  display: grid;
  min-height: 0;
  flex: 1;
  place-items: center;
}

.undo-bar {
  position: fixed;
  z-index: 20;
  right: 12px;
  bottom: max(12px, env(safe-area-inset-bottom));
  left: 12px;
  display: flex;
  min-height: 62px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px 10px 16px;
  border-radius: 10px;
  background: #28332f;
  box-shadow: 0 8px 24px rgb(0 0 0 / 22%);
  color: #ffffff;
  font-size: 15px;
}

.undo-bar span,
.undo-bar strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.undo-bar button {
  min-width: 68px;
  min-height: 44px;
  border: 1px solid rgb(255 255 255 / 55%);
  border-radius: 7px;
  background: transparent;
  color: #ffffff;
  font-weight: 700;
}
</style>
