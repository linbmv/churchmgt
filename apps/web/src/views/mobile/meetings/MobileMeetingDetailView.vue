<script setup lang="ts">
import { MeetingType, Role } from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
} from 'vant';
import { computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  formatMeetingFullDateTime,
  meetingStatusLabels,
  meetingTypeLabels,
  rosterModeLabels,
} from '@/composables/meetings';
import { useAuthStore } from '@/stores/auth';
import { useMeetingsStore } from '@/stores/meetings';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const meetingsStore = useMeetingsStore();
const meetingId = computed(() => String(route.params.id ?? ''));
const meeting = computed(() => meetingsStore.selectedMeeting);
const canManageMeeting = computed(() =>
  authStore.user?.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  ),
);
const rosterCount = computed(
  () => meetingsStore.selectedSummary?.rosterCount ?? meetingsStore.roster?.rows.length ?? 0,
);
const presentCount = computed(
  () =>
    meetingsStore.selectedSummary?.presentCount ??
    meetingsStore.roster?.rows.filter((row) => row.attendanceStatus === 'present').length ??
    0,
);
const notArrivedCount = computed(() => Math.max(0, rosterCount.value - presentCount.value));
const attendanceRate = computed(() =>
  rosterCount.value === 0 ? 0 : Math.round((presentCount.value / rosterCount.value) * 100),
);

function goBack(): void {
  void router.push({ name: 'mobile-meetings' });
}

function enterCheckIn(): void {
  const current = meeting.value;
  if (!current) return;
  void router.push({
    name:
      current.meetingType === MeetingType.Gospel
        ? 'mobile-gospel-check-in'
        : 'mobile-meeting-check-in',
    params: { id: current.id },
  });
}

function scanQr(): void {
  void router.push({ name: 'mobile-meeting-qr-scan', params: { id: meetingId.value } });
}

function showMyQr(): void {
  void router.push({ name: 'mobile-meeting-my-qr', params: { id: meetingId.value } });
}

watch(
  meetingId,
  async (id) => {
    if (!id) return;
    try {
      await meetingsStore.loadMeeting(id);
      if (canManageMeeting.value) {
        await meetingsStore.loadRoster(id).catch(() => undefined);
      }
    } catch {
      return;
    }
  },
  { immediate: true },
);
</script>

<template>
  <main class="meeting-detail-page">
    <van-nav-bar title="聚会详情" left-arrow safe-area-inset-top @click-left="goBack" />

    <div v-if="meetingsStore.detailLoading" class="meeting-detail-page__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载聚会</van-loading>
    </div>
    <template v-else-if="meeting">
      <section class="meeting-hero" aria-labelledby="meeting-title">
        <div class="meeting-hero__badges">
          <span>{{ meetingTypeLabels[meeting.meetingType] }}</span>
          <span :class="`meeting-status--${meeting.status}`">
            {{ meetingStatusLabels[meeting.status] }}
          </span>
        </div>
        <h1 id="meeting-title">{{ meeting.title }}</h1>
        <p class="meeting-hero__time">
          <van-icon name="clock-o" />
          {{ formatMeetingFullDateTime(meeting.scheduledAt) }}
        </p>
        <p><van-icon name="location-o" /> {{ meeting.location || '地点待定' }}</p>
        <p><van-icon name="manager-o" /> {{ meeting.speaker || '讲员待定' }}</p>
        <p><van-icon name="friends-o" /> {{ rosterModeLabels[meeting.rosterMode] }}</p>
      </section>

      <section class="meeting-content" aria-labelledby="meeting-content-title">
        <h2 id="meeting-content-title">主题与经文</h2>
        <div class="meeting-content__item">
          <span>聚会主题</span>
          <p>{{ meeting.theme || '暂未填写主题' }}</p>
        </div>
        <div class="meeting-content__item meeting-content__item--scripture">
          <span>主题经文</span>
          <blockquote>{{ meeting.scripture || '暂未填写主题经文' }}</blockquote>
        </div>
      </section>

      <section class="attendance-summary" aria-labelledby="attendance-summary-title">
        <header>
          <h2 id="attendance-summary-title">出席统计概要</h2>
          <span v-if="rosterCount > 0">到会率 {{ attendanceRate }}%</span>
        </header>
        <div class="attendance-summary__grid">
          <div>
            <strong>{{ rosterCount }}</strong>
            <span>应到</span>
          </div>
          <div class="attendance-summary__present">
            <strong>{{ presentCount }}</strong>
            <span>已到</span>
          </div>
          <div class="attendance-summary__absent">
            <strong>{{ notArrivedCount }}</strong>
            <span>未到</span>
          </div>
        </div>
        <p v-if="!canManageMeeting && rosterCount === 0" class="attendance-summary__hint">
          完整出席统计仅向管理员和小组长显示
        </p>
      </section>

      <section class="meeting-actions" aria-label="聚会签到操作">
        <button
          v-if="canManageMeeting"
          class="meeting-actions__primary"
          type="button"
          :disabled="meeting.status === 'cancelled'"
          @click="enterCheckIn"
        >
          <van-icon name="passed" size="26" />
          <span>进入签到</span>
        </button>
        <div class="meeting-actions__secondary">
          <button type="button" @click="scanQr">
            <van-icon name="scan" size="26" />
            <span>扫码签到</span>
          </button>
          <button type="button" @click="showMyQr">
            <van-icon name="qr" size="26" />
            <span>我的二维码</span>
          </button>
        </div>
      </section>
    </template>
    <van-empty v-else image-size="96" description="没有找到该聚会" />
  </main>
</template>

<style scoped>
.meeting-detail-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 28px;
  background: var(--color-canvas);
}

.meeting-detail-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.meeting-detail-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.meeting-detail-page__loading {
  display: grid;
  min-height: 65vh;
  place-items: center;
}

.meeting-hero,
.meeting-content,
.attendance-summary,
.meeting-actions {
  padding: 20px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.meeting-hero {
  background: linear-gradient(145deg, #125441 0, #1f8064 100%);
  color: #ffffff;
}

.meeting-hero__badges {
  display: flex;
  gap: 8px;
}

.meeting-hero__badges span {
  padding: 3px 9px;
  border-radius: 6px;
  background: rgb(255 255 255 / 15%);
  font-size: 14px;
  font-weight: 700;
}

.meeting-hero__badges .meeting-status--ongoing {
  background: #fff1d9;
  color: #7b430b;
}

.meeting-hero__badges .meeting-status--cancelled {
  background: #fce7e7;
  color: #9f242c;
}

.meeting-hero h1 {
  margin: 15px 0 12px;
  font-size: 28px;
  line-height: 1.35;
}

.meeting-hero p {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 5px 0 0;
  color: rgb(255 255 255 / 82%);
  font-size: 16px;
}

.meeting-hero__time {
  color: #ffffff !important;
  font-size: 18px !important;
  font-weight: 700;
}

.meeting-content,
.attendance-summary,
.meeting-actions {
  margin-top: 12px;
  border-top: 1px solid var(--color-border);
}

.meeting-content h2,
.attendance-summary h2 {
  margin: 0;
  font-size: 21px;
}

.meeting-content__item {
  margin-top: 16px;
  padding: 14px;
  border-left: 4px solid var(--color-brand);
  border-radius: 0 8px 8px 0;
  background: #f1f7f4;
}

.meeting-content__item span {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.meeting-content__item p,
.meeting-content__item blockquote {
  margin: 5px 0 0;
  font-size: 18px;
  font-weight: 650;
}

.meeting-content__item--scripture {
  border-left-color: var(--color-accent);
  background: #fff8ec;
}

.meeting-content__item blockquote {
  color: #6f4514;
  line-height: 1.7;
}

.attendance-summary header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.attendance-summary header > span {
  color: var(--color-brand-active);
  font-size: 15px;
  font-weight: 700;
}

.attendance-summary__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 16px;
}

.attendance-summary__grid div {
  display: grid;
  min-height: 92px;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: var(--color-canvas);
  place-content: center;
  text-align: center;
}

.attendance-summary__grid strong,
.attendance-summary__grid span {
  display: block;
}

.attendance-summary__grid strong {
  font-size: 28px;
  line-height: 1.1;
}

.attendance-summary__grid span {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.attendance-summary__present strong {
  color: var(--color-brand);
}

.attendance-summary__absent strong {
  color: var(--color-danger);
}

.attendance-summary__hint {
  margin: 13px 0 0;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.meeting-actions__primary,
.meeting-actions__secondary button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 9px;
  font-weight: 700;
}

.meeting-actions__primary {
  width: 100%;
  min-height: 58px;
  border: 0;
  background: var(--color-brand);
  color: #ffffff;
  font-size: 20px;
}

.meeting-actions__primary:disabled {
  background: #9ba6a2;
}

.meeting-actions__secondary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.meeting-actions__secondary button {
  min-height: 56px;
  border: 1px solid var(--color-brand);
  background: var(--color-surface);
  color: var(--color-brand-active);
}
</style>
