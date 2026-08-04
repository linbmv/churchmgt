<script setup lang="ts">
import {
  MeetingType,
  type MeetingListItemDto,
  type MeetingType as MeetingTypeValue,
} from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
} from 'vant';
import { onMounted, reactive } from 'vue';
import { useRouter } from 'vue-router';

import {
  formatMeetingDateTime,
  meetingStatusLabels,
  meetingTypeLabels,
  toIsoDate,
} from '@/composables/meetings';
import { useMeetingsStore } from '@/stores/meetings';

const router = useRouter();
const meetingsStore = useMeetingsStore();
const sixMonthsAgo = new Date();
sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

const filters = reactive<{
  type: MeetingTypeValue | null;
  from: string;
  to: string;
}>({
  type: null,
  from: toIsoDate(sixMonthsAgo),
  to: toIsoDate(new Date()),
});

const typeFilters: readonly { label: string; value: MeetingTypeValue | null }[] = [
  { label: '全部类型', value: null },
  { label: '主日', value: MeetingType.Sunday },
  { label: '祷告会', value: MeetingType.Prayer },
  { label: '小组', value: MeetingType.SmallGroup },
  { label: '福音', value: MeetingType.Gospel },
  { label: '特别聚会', value: MeetingType.Special },
];

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

function openMeeting(meeting: MeetingListItemDto): void {
  void router.push({ name: 'mobile-meeting-detail', params: { id: meeting.id } });
}

function attendanceText(meeting: MeetingListItemDto): string {
  return meeting.rosterCount > 0
    ? `${meeting.presentCount}/${meeting.rosterCount} 已到`
    : `${meeting.presentCount} 人已到`;
}

async function loadHistory(): Promise<void> {
  const query = {
    from: filters.from,
    to: filters.to,
    ...(filters.type ? { type: filters.type } : {}),
  };
  await meetingsStore.loadHistory(query).catch(() => undefined);
}

onMounted(() => {
  void meetingsStore.loadUpcoming().catch(() => undefined);
  void loadHistory();
});
</script>

<template>
  <main class="meeting-list-page">
    <van-nav-bar title="聚会" left-arrow safe-area-inset-top @click-left="goHome" />

    <section class="meeting-section meeting-section--upcoming" aria-labelledby="upcoming-title">
      <header class="meeting-section__header">
        <div>
          <p>置顶安排</p>
          <h1 id="upcoming-title">接下来的聚会</h1>
        </div>
        <van-icon name="calendar-o" size="28" aria-hidden="true" />
      </header>

      <div v-if="meetingsStore.upcomingLoading" class="meeting-list-page__loading">
        <van-loading color="var(--color-brand)" size="30">正在加载聚会</van-loading>
      </div>
      <van-empty
        v-else-if="meetingsStore.upcoming.length === 0"
        image-size="88"
        description="暂无即将开始的聚会"
      />
      <div v-else class="meeting-cards">
        <button
          v-for="meeting in meetingsStore.upcoming"
          :key="meeting.id"
          class="meeting-card"
          type="button"
          @click="openMeeting(meeting)"
        >
          <span class="meeting-card__date">{{ formatMeetingDateTime(meeting.scheduledAt) }}</span>
          <span class="meeting-card__heading">
            <strong>{{ meeting.title }}</strong>
            <span class="meeting-card__type">{{ meetingTypeLabels[meeting.meetingType] }}</span>
          </span>
          <span class="meeting-card__meta">
            <span><van-icon name="location-o" /> {{ meeting.location || '地点待定' }}</span>
            <span>{{ attendanceText(meeting) }}</span>
          </span>
          <span class="meeting-card__status" :class="`status--${meeting.status}`">
            {{ meetingStatusLabels[meeting.status] }}
          </span>
        </button>
      </div>
    </section>

    <section class="meeting-section" aria-labelledby="history-title">
      <header class="meeting-section__header meeting-section__header--plain">
        <div>
          <p>出席记录</p>
          <h2 id="history-title">历史聚会</h2>
        </div>
      </header>

      <div class="history-filters" aria-label="历史聚会筛选">
        <div class="filter-chips" role="group" aria-label="聚会类型">
          <button
            v-for="filter in typeFilters"
            :key="filter.label"
            class="filter-chip"
            :class="{ 'filter-chip--active': filters.type === filter.value }"
            type="button"
            :aria-pressed="filters.type === filter.value"
            @click="filters.type = filter.value"
          >
            {{ filter.label }}
          </button>
        </div>

        <div class="date-filter">
          <label>
            <span>开始日期</span>
            <input v-model="filters.from" type="date" :max="filters.to" />
          </label>
          <label>
            <span>结束日期</span>
            <input v-model="filters.to" type="date" :min="filters.from" />
          </label>
        </div>
        <button class="history-filters__submit" type="button" @click="loadHistory">
          筛选历史聚会
        </button>
      </div>

      <div v-if="meetingsStore.historyLoading" class="meeting-list-page__loading">
        <van-loading color="var(--color-brand)" size="30">正在筛选历史</van-loading>
      </div>
      <van-empty
        v-else-if="meetingsStore.history.length === 0"
        image-size="88"
        description="该条件下没有历史聚会"
      />
      <div v-else class="meeting-cards meeting-cards--history">
        <button
          v-for="meeting in meetingsStore.history"
          :key="meeting.id"
          class="meeting-card meeting-card--history"
          type="button"
          @click="openMeeting(meeting)"
        >
          <span class="meeting-card__date">{{ formatMeetingDateTime(meeting.scheduledAt) }}</span>
          <span class="meeting-card__heading">
            <strong>{{ meeting.title }}</strong>
            <span class="meeting-card__type">{{ meetingTypeLabels[meeting.meetingType] }}</span>
          </span>
          <span class="meeting-card__meta">
            <span>{{ meeting.speaker || '未记录讲员' }}</span>
            <span>{{ attendanceText(meeting) }}</span>
          </span>
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
.meeting-list-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 28px;
  background: var(--color-canvas);
}

.meeting-list-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.meeting-list-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.meeting-section {
  margin-top: 12px;
  padding: 20px 16px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.meeting-section--upcoming {
  margin-top: 0;
  border-top: 0;
  background: linear-gradient(180deg, #edf8f4 0, #ffffff 170px);
}

.meeting-section__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--color-brand-active);
}

.meeting-section__header--plain {
  color: var(--color-text);
}

.meeting-section__header p,
.meeting-section__header h1,
.meeting-section__header h2 {
  margin: 0;
}

.meeting-section__header p {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.meeting-section__header h1,
.meeting-section__header h2 {
  font-size: 23px;
  line-height: 1.35;
}

.meeting-cards {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}

.meeting-card {
  position: relative;
  display: flex;
  width: 100%;
  min-height: 138px;
  padding: 16px;
  border: 1px solid #cfe1da;
  border-radius: 10px;
  background: var(--color-surface);
  box-shadow: 0 5px 18px rgb(18 84 65 / 8%);
  color: var(--color-text);
  text-align: left;
  flex-direction: column;
}

.meeting-card:active {
  background: #f0f7f4;
}

.meeting-card__date {
  color: var(--color-brand-active);
  font-size: 16px;
  font-weight: 700;
}

.meeting-card__heading {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 9px;
  margin-top: 5px;
}

.meeting-card__heading strong {
  overflow: hidden;
  font-size: 21px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meeting-card__type {
  min-width: max-content;
  padding: 2px 7px;
  border-radius: 5px;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 14px;
  font-weight: 700;
}

.meeting-card__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  color: var(--color-text-secondary);
  font-size: 15px;
}

.meeting-card__meta span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meeting-card__status {
  position: absolute;
  top: 12px;
  right: 12px;
  padding: 3px 8px;
  border-radius: 5px;
  background: #eef1f0;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.meeting-card__status.status--ongoing {
  background: #fff1d9;
  color: #98530e;
}

.meeting-card__status.status--cancelled {
  background: #fce7e7;
  color: var(--color-danger);
}

.meeting-cards--history {
  margin-top: 18px;
}

.meeting-card--history {
  min-height: 126px;
  border-color: var(--color-border);
  box-shadow: none;
}

.history-filters {
  margin-top: 16px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
}

.filter-chips {
  display: flex;
  overflow-x: auto;
  gap: 8px;
  padding-bottom: 3px;
  scrollbar-width: none;
}

.filter-chips::-webkit-scrollbar {
  display: none;
}

.filter-chip {
  min-width: max-content;
  min-height: 46px;
  padding: 8px 13px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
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

.date-filter {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.date-filter label {
  display: grid;
  gap: 4px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.date-filter input {
  width: 100%;
  min-height: 48px;
  padding: 7px 8px;
  border: 1px solid var(--color-border);
  border-radius: 7px;
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 15px;
}

.history-filters__submit {
  width: 100%;
  min-height: 50px;
  margin-top: 12px;
  border: 0;
  border-radius: 8px;
  background: var(--color-brand);
  color: #ffffff;
  font-weight: 700;
}

.meeting-list-page__loading {
  display: grid;
  min-height: 150px;
  place-items: center;
}

@media (max-width: 360px) {
  .date-filter {
    grid-template-columns: 1fr;
  }
}
</style>
