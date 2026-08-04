<script setup lang="ts">
import type { ContactDetailResponseDto, FamilyGraphDto, FamilyGraphNodeDto } from '@pacams/shared';
import { PersonType } from '@pacams/shared';
import { ReloadOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Descriptions as ADescriptions,
  DescriptionsItem as ADescriptionsItem,
  Drawer as ADrawer,
  Empty as AEmpty,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Spin as ASpin,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { useContactSearch, useContactsApi } from '@/composables/contacts';
import { useFamilyApi } from '@/composables/family';

import DesktopManagementShell from '../contacts/DesktopManagementShell.vue';
import FamilyGraphChart from './FamilyGraphChart.vue';
import { familyGraphStatuses, getFamilyGraphStatus } from './familyGraphStatus';

interface ContactCandidate {
  id: string;
  displayName: string;
}

const route = useRoute();
const router = useRouter();
const familyApi = useFamilyApi();
const contactsApi = useContactsApi();
const { query: searchQuery, debouncedQuery } = useContactSearch('', 300);
const selectedPersonId = ref<string>();
const candidates = ref<ContactCandidate[]>([]);
const graph = ref<FamilyGraphDto | null>(null);
const graphLoading = ref(false);
const graphLoadFailed = ref(false);
const searching = ref(false);
const detailOpen = ref(false);
const detailLoading = ref(false);
const detailNode = ref<FamilyGraphNodeDto | null>(null);
const contactDetail = ref<ContactDetailResponseDto | null>(null);
let latestGraphRequest = 0;
let latestSearchRequest = 0;
let latestDetailRequest = 0;

const rootPersonId = computed(() => String(route.params.id ?? ''));
const graphTitle = computed(
  () => graph.value?.nodes.find(({ id }) => id === rootPersonId.value)?.displayName ?? '家庭关系图',
);
const primaryPhone = computed(() => {
  const detail = contactDetail.value;
  if (!detail) return '--';
  return 'primaryPhone' in detail ? detail.primaryPhone || '--' : detail.maskedPhone || '--';
});
const contactAddress = computed(() => {
  const detail = contactDetail.value;
  if (!detail || !('privateProfile' in detail)) return '--';
  return (
    [detail.privateProfile?.address, detail.privateProfile?.addressDetail]
      .filter((part): part is string => Boolean(part?.trim()))
      .join(' ') || '--'
  );
});
const contactGroups = computed(
  () => contactDetail.value?.groups.map(({ name }) => name).join('、') || '--',
);

function personTypeLabel(): string {
  return contactDetail.value?.personType === PersonType.GospelFriend ? '福音朋友' : '正式圣徒';
}

function genderLabel(): string {
  if (contactDetail.value?.gender === 'male') return '男';
  if (contactDetail.value?.gender === 'female') return '女';
  return '未填写';
}

function householdRoleLabel(role: FamilyGraphNodeDto['householdRole']): string {
  if (role === 'head') return '户主';
  if (role === 'spouse') return '配偶';
  if (role === 'child') return '子女';
  if (role === 'elder') return '长辈';
  return '未归入家庭';
}

async function searchContacts(): Promise<void> {
  const request = ++latestSearchRequest;
  searching.value = true;
  try {
    const response = await familyApi.searchContacts(debouncedQuery.value);
    if (request === latestSearchRequest) candidates.value = response.items;
  } catch {
    if (request === latestSearchRequest) candidates.value = [];
  } finally {
    if (request === latestSearchRequest) searching.value = false;
  }
}

async function loadGraph(personId: string): Promise<void> {
  const request = ++latestGraphRequest;
  graphLoading.value = true;
  graphLoadFailed.value = false;
  try {
    const response = await familyApi.getGraph(personId);
    if (request !== latestGraphRequest) return;
    graph.value = response;

    const root = response.nodes.find(({ id }) => id === personId);
    if (root && !candidates.value.some(({ id }) => id === root.id)) {
      candidates.value = [root, ...candidates.value];
    }
  } catch {
    if (request === latestGraphRequest) {
      graph.value = null;
      graphLoadFailed.value = true;
    }
  } finally {
    if (request === latestGraphRequest) graphLoading.value = false;
  }
}

function selectPerson(value: unknown): void {
  const personId = typeof value === 'string' ? value : '';
  if (!personId) {
    void router.replace({ name: 'desktop-family' });
    return;
  }
  void router.replace({ name: 'desktop-family', params: { id: personId } });
}

async function openNodeDetail(node: FamilyGraphNodeDto): Promise<void> {
  const request = ++latestDetailRequest;
  detailNode.value = node;
  contactDetail.value = null;
  detailOpen.value = true;
  detailLoading.value = true;
  try {
    const response = await contactsApi.get(node.id);
    if (request === latestDetailRequest) contactDetail.value = response;
  } finally {
    if (request === latestDetailRequest) detailLoading.value = false;
  }
}

function closeDetail(): void {
  latestDetailRequest += 1;
  detailOpen.value = false;
  detailLoading.value = false;
  detailNode.value = null;
  contactDetail.value = null;
}

watch(
  rootPersonId,
  (personId) => {
    selectedPersonId.value = personId || undefined;
    graph.value = null;
    graphLoadFailed.value = false;
    if (personId) void loadGraph(personId);
  },
  { immediate: true },
);

watch(
  debouncedQuery,
  () => {
    void searchContacts();
  },
  { immediate: true },
);
</script>

<template>
  <desktop-management-shell selected="contacts" title="家庭关系图">
    <template #topbar-actions>
      <span v-if="graph" class="graph-summary">
        {{ graphTitle }} · {{ graph.nodes.length }} 人 · {{ graph.edges.length }} 条关系
      </span>
    </template>

    <section class="family-graph-toolbar" aria-label="家庭关系图筛选">
      <a-select
        v-model:value="selectedPersonId"
        v-model:search-value="searchQuery"
        class="person-select"
        show-search
        allow-clear
        :filter-option="false"
        :loading="searching"
        :not-found-content="searching ? '正在搜索' : '没有找到联系人'"
        placeholder="搜索姓名、全拼或拼音首字母"
        @change="selectPerson"
      >
        <a-select-option
          v-for="person in candidates"
          :key="person.id"
          :value="person.id"
          :label="person.displayName"
        >
          {{ person.displayName }}
        </a-select-option>
      </a-select>

      <a-tooltip title="刷新关系图">
        <a-button
          aria-label="刷新关系图"
          :disabled="!rootPersonId"
          :loading="graphLoading"
          @click="loadGraph(rootPersonId)"
        >
          <template #icon><reload-outlined /></template>
        </a-button>
      </a-tooltip>

      <div class="status-legend" aria-label="聚会状态图例">
        <span v-for="status in familyGraphStatuses" :key="status.key">
          <i :style="{ backgroundColor: status.color }" aria-hidden="true" />
          {{ status.label }}
        </span>
      </div>
    </section>

    <section class="family-graph-workspace" aria-live="polite">
      <div v-if="graphLoading" class="family-graph-state">
        <a-spin size="large" tip="正在加载家庭关系" />
      </div>
      <a-empty
        v-else-if="graphLoadFailed"
        class="family-graph-state"
        description="家庭关系图加载失败"
      >
        <a-button type="primary" @click="loadGraph(rootPersonId)">重新加载</a-button>
      </a-empty>
      <a-empty v-else-if="!graph" class="family-graph-state" description="请选择联系人" />
      <family-graph-chart
        v-else
        :graph="graph"
        :focus-person-id="rootPersonId"
        @node-dblclick="openNodeDetail"
      />
    </section>

    <a-drawer :open="detailOpen" :width="520" title="联系人详情" @close="closeDetail">
      <div v-if="detailLoading" class="contact-detail-state">
        <a-spin size="large" />
      </div>
      <template v-else-if="contactDetail && detailNode">
        <div class="contact-detail-heading">
          <span aria-hidden="true">
            {{ contactDetail.displayName.trim().charAt(0) || '人' }}
          </span>
          <div>
            <h2>{{ contactDetail.displayName }}</h2>
            <a-space :size="6">
              <a-tag
                :color="contactDetail.personType === PersonType.GospelFriend ? 'orange' : 'green'"
              >
                {{ personTypeLabel() }}
              </a-tag>
              <a-tag :color="getFamilyGraphStatus(detailNode.status).color">
                聚会{{ getFamilyGraphStatus(detailNode.status).label }}
              </a-tag>
            </a-space>
          </div>
        </div>

        <a-descriptions class="contact-details" :column="1" bordered size="middle">
          <a-descriptions-item label="性别">{{ genderLabel() }}</a-descriptions-item>
          <a-descriptions-item label="手机号">{{ primaryPhone }}</a-descriptions-item>
          <a-descriptions-item label="所属分组">{{ contactGroups }}</a-descriptions-item>
          <a-descriptions-item label="家庭角色">
            {{ householdRoleLabel(detailNode.householdRole) }}
          </a-descriptions-item>
          <a-descriptions-item label="地址">{{ contactAddress }}</a-descriptions-item>
        </a-descriptions>
      </template>
      <a-empty v-else description="联系人详情加载失败" />
    </a-drawer>
  </desktop-management-shell>
</template>

<style scoped>
.graph-summary {
  color: var(--color-text-secondary);
  font-size: 14px;
}

.family-graph-toolbar {
  display: flex;
  min-height: 58px;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
  background: var(--color-surface);
}

.person-select {
  width: min(420px, 42vw);
}

.status-legend {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-left: auto;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.status-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.status-legend i {
  width: 12px;
  height: 12px;
  border: 1px solid rgb(31 41 55 / 25%);
  border-radius: 50%;
}

.family-graph-workspace {
  position: relative;
  height: calc(100vh - 190px);
  min-height: 560px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 0 0 6px 6px;
  background: var(--color-surface);
}

.family-graph-state {
  display: grid;
  height: 100%;
  min-height: 560px;
  place-items: center;
}

.contact-detail-state {
  display: grid;
  min-height: 320px;
  place-items: center;
}

.contact-detail-heading {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 18px;
}

.contact-detail-heading > span {
  display: grid;
  width: 58px;
  height: 58px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 24px;
  font-weight: 700;
  place-items: center;
}

.contact-detail-heading h2 {
  margin: 0 0 6px;
  font-size: 22px;
  line-height: 1.35;
}

.contact-details :deep(.ant-descriptions-item-label) {
  width: 112px;
  color: var(--color-text-secondary);
  font-weight: 600;
}
</style>
