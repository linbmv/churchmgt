<script setup lang="ts">
import type { ContactListQueryDto, PersonType } from '@pacams/shared';
import { PersonType as PersonTypeValue, Role } from '@pacams/shared';
import {
  Empty as VanEmpty,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
} from 'vant';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { sortContactsByPinyin, useContactSearch } from '@/composables/contacts';
import { useAuthStore } from '@/stores/auth';
import { useContactsStore } from '@/stores/contacts';

import ContactVirtualList from './ContactVirtualList.vue';

const router = useRouter();
const authStore = useAuthStore();
const contactsStore = useContactsStore();
const { query, debouncedQuery } = useContactSearch('', 300);
const selectedType = ref<PersonType | null>(null);
const selectedGroup = ref<string | null>(null);
const canManageContacts = computed(() =>
  authStore.user?.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  ),
);

const personTypeFilters: readonly { label: string; value: PersonType | null }[] = [
  { label: '全部身份', value: null },
  { label: '正式圣徒', value: PersonTypeValue.Member },
  { label: '福音朋友', value: PersonTypeValue.GospelFriend },
];

const sortedContacts = computed(() => sortContactsByPinyin(contactsStore.items));
const groupNames = computed<Record<string, string>>(() =>
  Object.fromEntries(contactsStore.flatGroups.map((group) => [group.id, group.name])),
);

async function loadContacts(): Promise<void> {
  const request: ContactListQueryDto = { page: 1, pageSize: 500 };
  if (debouncedQuery.value) request.q = debouncedQuery.value;
  if (selectedType.value) request.type = selectedType.value;
  if (selectedGroup.value) request.group = selectedGroup.value;

  try {
    await contactsStore.loadContacts(request);
  } catch {
    return;
  }
}

function openContact(id: string): void {
  void router.push({ name: 'mobile-contact-detail', params: { id } });
}

function openCreate(): void {
  void router.push({ name: 'mobile-contact-create' });
}

function goHome(): void {
  void router.push({ name: 'mobile-home' });
}

watch(
  [debouncedQuery, selectedType, selectedGroup],
  () => {
    void loadContacts();
  },
  { immediate: true },
);

onMounted(() => {
  void contactsStore.loadGroups().catch(() => undefined);
});
</script>

<template>
  <main class="mobile-contacts">
    <van-nav-bar title="联系人" left-arrow safe-area-inset-top @click-left="goHome">
      <template #right>
        <button
          v-if="canManageContacts"
          class="mobile-contacts__add"
          type="button"
          aria-label="新增联系人"
          @click="openCreate"
        >
          <van-icon name="plus" size="26" />
        </button>
      </template>
    </van-nav-bar>

    <section class="mobile-contacts__tools" aria-label="搜索和筛选">
      <van-field
        v-model="query"
        class="mobile-contacts__search"
        left-icon="search"
        clearable
        placeholder="搜索姓名、全拼或首字母"
        aria-label="搜索联系人"
      />

      <div class="mobile-contacts__chips" role="group" aria-label="身份筛选">
        <button
          v-for="filter in personTypeFilters"
          :key="filter.label"
          class="filter-chip"
          :class="{ 'filter-chip--active': selectedType === filter.value }"
          type="button"
          :aria-pressed="selectedType === filter.value"
          @click="selectedType = filter.value"
        >
          {{ filter.label }}
        </button>
      </div>

      <div class="mobile-contacts__chips" role="group" aria-label="分组筛选">
        <button
          class="filter-chip"
          :class="{ 'filter-chip--active': selectedGroup === null }"
          type="button"
          :aria-pressed="selectedGroup === null"
          @click="selectedGroup = null"
        >
          全部分组
        </button>
        <button
          v-for="group in contactsStore.flatGroups"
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
    </section>

    <div class="mobile-contacts__summary" aria-live="polite">
      共 {{ contactsStore.pagination.total }} 人
    </div>

    <div
      v-if="contactsStore.listLoading && contactsStore.items.length === 0"
      class="mobile-contacts__loading"
    >
      <van-loading color="var(--color-brand)" size="32">正在加载联系人</van-loading>
    </div>
    <van-empty
      v-else-if="sortedContacts.length === 0"
      class="mobile-contacts__empty"
      image-size="96"
      description="没有找到联系人"
    />
    <contact-virtual-list
      v-else
      :contacts="sortedContacts"
      :group-names="groupNames"
      @select="openContact"
    />
  </main>
</template>

<style scoped>
.mobile-contacts {
  display: flex;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-canvas);
  flex-direction: column;
}

.mobile-contacts :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.mobile-contacts :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.mobile-contacts__add {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.mobile-contacts__tools {
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.mobile-contacts__search {
  overflow: hidden;
  padding: 4px 14px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
}

.mobile-contacts__chips {
  display: flex;
  overflow-x: auto;
  gap: 8px;
  margin-top: 10px;
  padding-bottom: 2px;
  scrollbar-width: none;
}

.mobile-contacts__chips::-webkit-scrollbar {
  display: none;
}

.filter-chip {
  min-width: max-content;
  min-height: var(--touch-target-size);
  padding: 8px 14px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 16px;
}

.filter-chip--active {
  border-color: var(--color-brand);
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
}

.mobile-contacts__summary {
  padding: 6px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-canvas);
  color: var(--color-text-secondary);
  font-size: 15px;
}

.mobile-contacts__loading,
.mobile-contacts__empty {
  display: grid;
  min-height: 0;
  flex: 1;
  place-items: center;
}

.mobile-contacts__loading :deep(.van-loading__text),
.mobile-contacts__empty :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

@media (max-height: 650px) {
  .mobile-contacts__tools {
    padding-top: 8px;
    padding-bottom: 6px;
  }

  .mobile-contacts__chips {
    margin-top: 6px;
  }

  .filter-chip {
    min-height: 42px;
    padding-top: 5px;
    padding-bottom: 5px;
  }
}
</style>
