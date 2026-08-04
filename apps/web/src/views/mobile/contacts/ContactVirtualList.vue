<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  getContactInitial,
  getMaskedPrimaryPhone,
  type ContactListRecord,
} from '@/composables/contacts';

const props = defineProps<{
  contacts: readonly ContactListRecord[];
  groupNames: Readonly<Record<string, string>>;
}>();

const emit = defineEmits<{
  select: [id: string];
}>();

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const rowHeight = 92;
const bufferRows = 6;
const viewport = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportHeight = ref(0);
let resizeObserver: ResizeObserver | undefined;

const totalHeight = computed(() => props.contacts.length * rowHeight);
const startIndex = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / rowHeight) - bufferRows),
);
const endIndex = computed(() =>
  Math.min(
    props.contacts.length,
    Math.ceil((scrollTop.value + viewportHeight.value) / rowHeight) + bufferRows,
  ),
);
const visibleContacts = computed(() => props.contacts.slice(startIndex.value, endIndex.value));
const offsetTop = computed(() => startIndex.value * rowHeight);
const activeLetter = computed(() => {
  const index = Math.min(Math.floor(scrollTop.value / rowHeight), props.contacts.length - 1);
  const contact = props.contacts[index];
  return contact ? getContactInitial(contact) : '';
});
const firstIndexByLetter = computed(() => {
  const indexes = new Map<string, number>();
  props.contacts.forEach((contact, index) => {
    const letter = getContactInitial(contact);
    if (!indexes.has(letter)) indexes.set(letter, index);
  });
  return indexes;
});

function updateViewportHeight(): void {
  viewportHeight.value = viewport.value?.clientHeight ?? 0;
}

function handleScroll(event: Event): void {
  scrollTop.value = (event.currentTarget as HTMLElement).scrollTop;
}

function scrollToLetter(letter: string): void {
  let index = firstIndexByLetter.value.get(letter);
  if (index === undefined) {
    const requestedIndex = alphabet.indexOf(letter);
    for (let next = requestedIndex + 1; next < alphabet.length; next += 1) {
      const nextLetter = alphabet[next];
      if (nextLetter === undefined) continue;
      index = firstIndexByLetter.value.get(nextLetter);
      if (index !== undefined) break;
    }
  }
  if (index === undefined) return;

  viewport.value?.scrollTo({ top: index * rowHeight, behavior: 'auto' });
}

function getGroupLabel(contact: ContactListRecord): string {
  const names = contact.groupIds
    .map((id) => props.groupNames[id])
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(' · ') : '未分组';
}

function getPersonTypeLabel(contact: ContactListRecord): string {
  return contact.personType === 'gospel_friend' ? '福音朋友' : '正式圣徒';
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
  () => props.contacts,
  () => {
    scrollTop.value = 0;
    void nextTick(() => viewport.value?.scrollTo({ top: 0 }));
  },
);
</script>

<template>
  <div class="contact-virtual-list">
    <div
      ref="viewport"
      class="contact-virtual-list__viewport"
      role="list"
      aria-label="联系人列表"
      @scroll.passive="handleScroll"
    >
      <div class="contact-virtual-list__spacer" :style="{ height: `${totalHeight}px` }">
        <div
          class="contact-virtual-list__window"
          :style="{ transform: `translateY(${offsetTop}px)` }"
        >
          <button
            v-for="contact in visibleContacts"
            :key="contact.id"
            class="contact-row"
            type="button"
            role="listitem"
            :style="{ height: `${rowHeight}px` }"
            @click="emit('select', contact.id)"
          >
            <span class="contact-row__avatar" aria-hidden="true">
              {{ contact.displayName.trim().charAt(0) || '人' }}
            </span>
            <span class="contact-row__content">
              <span class="contact-row__heading">
                <strong>{{ contact.displayName }}</strong>
                <span
                  class="contact-row__type"
                  :class="{ 'contact-row__type--gospel': contact.personType === 'gospel_friend' }"
                >
                  {{ getPersonTypeLabel(contact) }}
                </span>
              </span>
              <span class="contact-row__meta">
                {{ getMaskedPrimaryPhone(contact) || '暂无电话' }} · {{ getGroupLabel(contact) }}
              </span>
            </span>
            <span class="contact-row__arrow" aria-hidden="true">›</span>
          </button>
        </div>
      </div>
    </div>

    <nav class="contact-index" aria-label="拼音索引">
      <button
        v-for="letter in alphabet"
        :key="letter"
        class="contact-index__letter"
        :class="{ 'contact-index__letter--active': activeLetter === letter }"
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
.contact-virtual-list {
  position: relative;
  min-height: 0;
  flex: 1;
  background: var(--color-surface);
}

.contact-virtual-list__viewport {
  position: absolute;
  overflow-y: auto;
  inset: 0;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.contact-virtual-list__spacer {
  position: relative;
  width: 100%;
}

.contact-virtual-list__window {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
}

.contact-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  padding: 10px 54px 10px 16px;
  border: 0;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
}

.contact-row:active {
  background: #eef4f1;
}

.contact-row__avatar {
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

.contact-row__content {
  min-width: 0;
  flex: 1;
}

.contact-row__heading {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.contact-row__heading strong {
  overflow: hidden;
  font-size: var(--app-font-size);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.contact-row__type {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 14px;
}

.contact-row__type--gospel {
  background: #fff1d9;
  color: #8c5316;
}

.contact-row__meta {
  display: block;
  overflow: hidden;
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.contact-row__arrow {
  position: absolute;
  right: 40px;
  color: #98a2b3;
  font-size: 28px;
}

.contact-index {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: 0;
  display: flex;
  width: 40px;
  padding: 4px 0;
  border-radius: 8px 0 0 8px;
  background: rgb(255 255 255 / 92%);
  box-shadow: 0 2px 10px rgb(31 41 55 / 12%);
  flex-direction: column;
  transform: translateY(-50%);
}

.contact-index__letter {
  width: 40px;
  height: clamp(13px, 2.4vh, 20px);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}

.contact-index__letter--active {
  background: var(--color-brand);
  color: #ffffff;
}
</style>
