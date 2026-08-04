<script setup lang="ts">
import type { MeetingRosterRowDto } from '@pacams/shared';
import { Icon as VanIcon } from 'vant';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { getMeetingInitial } from '@/composables/meetings';

const props = defineProps<{
  rows: readonly MeetingRosterRowDto[];
  groupNames: Readonly<Record<string, string>>;
  pendingIds: ReadonlySet<string>;
}>();

const emit = defineEmits<{
  select: [row: MeetingRosterRowDto];
}>();

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const rowHeight = 94;
const bufferRows = 6;
const viewport = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportHeight = ref(0);
let resizeObserver: ResizeObserver | undefined;

const totalHeight = computed(() => props.rows.length * rowHeight);
const startIndex = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / rowHeight) - bufferRows),
);
const endIndex = computed(() =>
  Math.min(
    props.rows.length,
    Math.ceil((scrollTop.value + viewportHeight.value) / rowHeight) + bufferRows,
  ),
);
const visibleRows = computed(() => props.rows.slice(startIndex.value, endIndex.value));
const offsetTop = computed(() => startIndex.value * rowHeight);
const firstIndexByLetter = computed(() => {
  const indexes = new Map<string, number>();
  props.rows.forEach((row, index) => {
    const letter = getMeetingInitial(row);
    if (!indexes.has(letter)) indexes.set(letter, index);
  });
  return indexes;
});
const activeLetter = computed(() => {
  const index = Math.min(Math.floor(scrollTop.value / rowHeight), props.rows.length - 1);
  const row = props.rows[index];
  return row ? getMeetingInitial(row) : '';
});

function updateViewportHeight(): void {
  viewportHeight.value = viewport.value?.clientHeight ?? 0;
}

function handleScroll(event: Event): void {
  scrollTop.value = (event.currentTarget as HTMLElement).scrollTop;
}

function isStoredSigned(row: MeetingRosterRowDto): boolean {
  return row.attendanceStatus === 'present' || row.attendanceStatus === 'leave';
}

function isChecked(row: MeetingRosterRowDto): boolean {
  return isStoredSigned(row) || props.pendingIds.has(row.personId);
}

function groupLabel(row: MeetingRosterRowDto): string {
  const labels = row.groupIds
    .map((groupId) => props.groupNames[groupId])
    .filter((name): name is string => Boolean(name));
  return labels.length > 0 ? labels.join(' · ') : row.source === 'invited' ? '邀请名单' : '未分组';
}

function selectRow(row: MeetingRosterRowDto): void {
  if (isStoredSigned(row)) return;
  emit('select', row);
}

function scrollToLetter(letter: string): void {
  let index = firstIndexByLetter.value.get(letter);
  if (index === undefined) {
    const requestedIndex = alphabet.indexOf(letter);
    for (let next = requestedIndex + 1; next < alphabet.length; next += 1) {
      const nextLetter = alphabet[next];
      if (!nextLetter) continue;
      index = firstIndexByLetter.value.get(nextLetter);
      if (index !== undefined) break;
    }
  }
  if (index === undefined) return;
  viewport.value?.scrollTo({ top: index * rowHeight, behavior: 'auto' });
}

onMounted(() => {
  updateViewportHeight();
  if (viewport.value) {
    resizeObserver = new ResizeObserver(updateViewportHeight);
    resizeObserver.observe(viewport.value);
  }
  window.addEventListener('resize', updateViewportHeight, { passive: true });
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  window.removeEventListener('resize', updateViewportHeight);
});

watch(
  () => props.rows,
  () => {
    scrollTop.value = 0;
    void nextTick(() => viewport.value?.scrollTo({ top: 0 }));
  },
);
</script>

<template>
  <div class="roster-virtual-list">
    <div
      ref="viewport"
      class="roster-virtual-list__viewport"
      role="list"
      aria-label="签到名单"
      @scroll.passive="handleScroll"
    >
      <div class="roster-virtual-list__spacer" :style="{ height: `${totalHeight}px` }">
        <div
          class="roster-virtual-list__window"
          :style="{ transform: `translateY(${offsetTop}px)` }"
        >
          <button
            v-for="row in visibleRows"
            :key="row.personId"
            class="roster-row"
            :class="{
              'roster-row--checked': isChecked(row),
              'roster-row--pending': pendingIds.has(row.personId),
            }"
            type="button"
            role="listitem"
            :disabled="isStoredSigned(row)"
            :style="{ height: `${rowHeight}px` }"
            @click="selectRow(row)"
          >
            <span class="roster-row__avatar" aria-hidden="true">
              {{ row.displayName.trim().charAt(0) || '人' }}
            </span>
            <span class="roster-row__content">
              <strong>{{ row.displayName }}</strong>
              <span>{{ groupLabel(row) }}</span>
              <small v-if="row.attendanceMethod === 'proxy'">代签</small>
            </span>
            <span
              class="roster-row__checkbox"
              :class="{ 'roster-row__checkbox--checked': isChecked(row) }"
              :aria-label="isChecked(row) ? `${row.displayName}已签到` : `为${row.displayName}签到`"
            >
              <van-icon v-if="isChecked(row)" name="success" size="38" />
            </span>
          </button>
        </div>
      </div>
    </div>

    <nav class="roster-index" aria-label="拼音索引">
      <button
        v-for="letter in alphabet"
        :key="letter"
        class="roster-index__letter"
        :class="{ 'roster-index__letter--active': activeLetter === letter }"
        type="button"
        :aria-label="`跳到 ${letter}`"
        @click="scrollToLetter(letter)"
      >
        {{ letter }}
      </button>
    </nav>
  </div>
</template>

<style scoped>
.roster-virtual-list {
  position: relative;
  min-height: 0;
  flex: 1;
  background: var(--color-surface);
}

.roster-virtual-list__viewport {
  position: absolute;
  overflow-y: auto;
  inset: 0;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.roster-virtual-list__spacer {
  position: relative;
  width: 100%;
}

.roster-virtual-list__window {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
}

.roster-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  padding: 9px 49px 9px 14px;
  border: 0;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
}

.roster-row:active:not(:disabled) {
  background: #edf6f2;
}

.roster-row:disabled {
  opacity: 1;
}

.roster-row--checked {
  background: #f0f8f5;
}

.roster-row--pending {
  background: #fff8ec;
}

.roster-row__avatar {
  display: grid;
  width: 50px;
  height: 50px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 21px;
  font-weight: 700;
  place-items: center;
}

.roster-row__content {
  display: block;
  min-width: 0;
  flex: 1;
}

.roster-row__content strong,
.roster-row__content span,
.roster-row__content small {
  display: block;
}

.roster-row__content strong {
  overflow: hidden;
  font-size: 20px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.roster-row__content span {
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 14px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.roster-row__content small {
  color: #98530e;
  font-size: 13px;
}

.roster-row__checkbox {
  display: grid;
  width: 60px;
  height: 60px;
  flex: none;
  border: 3px solid #9ca9a4;
  border-radius: 10px;
  background: #ffffff;
  color: #ffffff;
  place-items: center;
}

.roster-row__checkbox--checked {
  border-color: var(--color-brand);
  background: var(--color-brand);
}

.roster-index {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: 2px;
  display: grid;
  width: 42px;
  padding: 3px 0;
  border-radius: 20px;
  background: rgb(255 255 255 / 88%);
  box-shadow: 0 2px 12px rgb(31 41 55 / 10%);
  transform: translateY(-50%);
}

.roster-index__letter {
  width: 42px;
  height: 14px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
}

.roster-index__letter--active {
  border-radius: 8px;
  background: var(--color-brand);
  color: #ffffff;
}
</style>
