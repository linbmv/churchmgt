<script setup lang="ts">
import type {
  CommonChildRelationshipSuggestionDto,
  CreateRelationshipResponseDto,
  FamilyRelationshipDto,
  FamilyViewDto,
  RelationshipType,
  SpouseConflictWarningResponseDto,
} from '@pacams/shared';
import { RelationshipType as RelationshipTypeValue, Role } from '@pacams/shared';
import {
  Button as VanButton,
  Collapse as VanCollapse,
  CollapseItem as VanCollapseItem,
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
} from 'vant';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { useFamilyApi } from '@/composables/family';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

import AddRelationshipSheet from './AddRelationshipSheet.vue';
import CommonChildrenDialog from './CommonChildrenDialog.vue';
import RemoveRelationshipDialog from './RemoveRelationshipDialog.vue';
import RelationshipConflictDialog from './RelationshipConflictDialog.vue';

interface RelationshipGroup {
  type: RelationshipType;
  title: string;
  emptyText: string;
  relationships: FamilyRelationshipDto[];
}

const props = defineProps<{
  personId: string;
  personName: string;
}>();

const groupDefinitions: ReadonlyArray<Pick<RelationshipGroup, 'type' | 'title' | 'emptyText'>> = [
  { type: RelationshipTypeValue.Spouse, title: '配偶', emptyText: '未添加配偶' },
  { type: RelationshipTypeValue.Parent, title: '子女', emptyText: '未添加子女' },
  { type: RelationshipTypeValue.Child, title: '父母', emptyText: '未添加父母' },
  { type: RelationshipTypeValue.Sibling, title: '兄弟姊妹', emptyText: '未添加兄弟姊妹' },
];

const router = useRouter();
const authStore = useAuthStore();
const familyApi = useFamilyApi();
const family = ref<FamilyViewDto | null>(null);
const loading = ref(false);
const loadFailed = ref(false);
const expandedGroups = ref<RelationshipType[]>(groupDefinitions.map(({ type }) => type));
const addRelationshipOpen = ref(false);
const conflict = ref<SpouseConflictWarningResponseDto | null>(null);
const conflictRelatedName = ref('');
const childSuggestions = ref<CommonChildRelationshipSuggestionDto[]>([]);
const suggestedSpouseName = ref('');
const linkingChildren = ref(false);
const pendingRemoval = ref<FamilyRelationshipDto | null>(null);
const removingRelationship = ref(false);
let latestRequest = 0;

const canManageFamily = computed(() =>
  authStore.user?.roles.some((role) => role === Role.SuperAdmin || role === Role.Admin),
);

const relationshipGroups = computed<RelationshipGroup[]>(() =>
  groupDefinitions.map((definition) => ({
    ...definition,
    relationships: family.value?.relationships.filter(({ type }) => type === definition.type) ?? [],
  })),
);

const excludedPersonIds = computed(
  () => family.value?.relationships.map(({ relatedId }) => relatedId) ?? [],
);

async function loadFamily(): Promise<void> {
  const personId = props.personId;
  if (!personId) return;

  const request = ++latestRequest;
  loading.value = true;
  loadFailed.value = false;
  try {
    const response = await familyApi.getFamily(personId);
    if (request === latestRequest) family.value = response;
  } catch {
    if (request === latestRequest) {
      family.value = null;
      loadFailed.value = true;
    }
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function openContact(personId: string): void {
  void router.push({
    name: 'mobile-contact-detail',
    params: { id: personId },
    query: { tab: 'family' },
  });
}

async function handleRelationshipCreated(response: CreateRelationshipResponseDto): Promise<void> {
  addRelationshipOpen.value = false;
  notifySuccess('家庭关系已添加');
  await loadFamily();

  if (response.suggestions.length > 0) {
    childSuggestions.value = response.suggestions;
    const spouseId = response.relationship.relatedId;
    suggestedSpouseName.value =
      family.value?.relationships.find(({ relatedId }) => relatedId === spouseId)?.relatedPerson
        .displayName ?? '新配偶';
  }
}

function showConflict(
  nextConflict: SpouseConflictWarningResponseDto,
  relatedPerson: { displayName: string },
): void {
  conflict.value = nextConflict;
  conflictRelatedName.value = relatedPerson.displayName;
}

async function linkCommonChildren(
  suggestions: CommonChildRelationshipSuggestionDto[],
): Promise<void> {
  if (linkingChildren.value) return;

  linkingChildren.value = true;
  try {
    for (const suggestion of suggestions) {
      for (const parentId of suggestion.parentIds) {
        await familyApi.createRelationship({
          subjectId: parentId,
          relatedId: suggestion.child.id,
          type: RelationshipTypeValue.Parent,
        });
      }
    }

    childSuggestions.value = [];
    notifySuccess(suggestions.length > 0 ? '共同子女已关联' : '已保留当前关系');
    await loadFamily();
  } catch (error) {
    notifyError(error instanceof Error ? error.message : '共同子女关联失败');
  } finally {
    linkingChildren.value = false;
  }
}

async function removeRelationship(): Promise<void> {
  const relationship = pendingRemoval.value;
  if (!relationship || removingRelationship.value) return;

  removingRelationship.value = true;
  try {
    await familyApi.deleteRelationship(relationship.id);
    pendingRemoval.value = null;
    notifySuccess('家庭关系已解除');
    await loadFamily();
  } finally {
    removingRelationship.value = false;
  }
}

watch(
  () => props.personId,
  () => {
    void loadFamily();
  },
  { immediate: true },
);
</script>

<template>
  <section class="mobile-family" :aria-label="`${personName}的家庭关系`">
    <div class="mobile-family__heading">
      <div>
        <h2>家庭关系</h2>
        <p>共 {{ family?.relationships.length ?? 0 }} 位关联联系人</p>
      </div>
      <van-button
        v-if="canManageFamily"
        class="mobile-family__add"
        type="primary"
        icon="plus"
        @click="addRelationshipOpen = true"
      >
        添加关系
      </van-button>
    </div>

    <div v-if="loading" class="mobile-family__state">
      <van-loading color="var(--color-brand)" size="30">正在加载家庭关系</van-loading>
    </div>

    <van-empty
      v-else-if="loadFailed"
      class="mobile-family__state"
      image-size="82"
      description="家庭关系加载失败"
    >
      <van-button plain type="primary" @click="loadFamily">重新加载</van-button>
    </van-empty>

    <van-collapse v-else v-model="expandedGroups" class="relationship-chain">
      <van-collapse-item
        v-for="group in relationshipGroups"
        :key="group.type"
        :name="group.type"
        class="relationship-group"
      >
        <template #title>
          <span class="relationship-group__title">{{ group.title }}</span>
          <span class="relationship-group__count">{{ group.relationships.length }}</span>
        </template>

        <p v-if="group.relationships.length === 0" class="relationship-group__empty">
          {{ group.emptyText }}
        </p>
        <div
          v-for="relationship in group.relationships"
          v-else
          :key="relationship.id"
          class="relationship-person"
        >
          <button
            class="relationship-person__link"
            type="button"
            @click="openContact(relationship.relatedPerson.id)"
          >
            <span class="relationship-person__avatar" aria-hidden="true">
              {{ relationship.relatedPerson.displayName.trim().charAt(0) || '人' }}
            </span>
            <span class="relationship-person__name">
              {{ relationship.relatedPerson.displayName }}
            </span>
            <van-icon name="arrow" size="20" aria-hidden="true" />
          </button>
          <button
            v-if="canManageFamily"
            class="relationship-person__remove"
            type="button"
            :aria-label="`解除与${relationship.relatedPerson.displayName}的关系`"
            @click="pendingRemoval = relationship"
          >
            <van-icon name="delete-o" size="22" />
          </button>
        </div>
      </van-collapse-item>
    </van-collapse>

    <add-relationship-sheet
      :show="addRelationshipOpen"
      :subject-id="personId"
      :subject-name="personName"
      :excluded-person-ids="excludedPersonIds"
      @close="addRelationshipOpen = false"
      @created="handleRelationshipCreated"
      @conflict="showConflict"
    />

    <relationship-conflict-dialog
      :show="Boolean(conflict)"
      :subject-id="personId"
      :subject-name="personName"
      :related-name="conflictRelatedName"
      :conflict="conflict"
      @close="conflict = null"
    />

    <common-children-dialog
      :show="childSuggestions.length > 0"
      :suggestions="childSuggestions"
      :spouse-name="suggestedSpouseName"
      :linking="linkingChildren"
      @cancel="childSuggestions = []"
      @confirm="linkCommonChildren"
    />

    <remove-relationship-dialog
      :show="Boolean(pendingRemoval)"
      :subject-name="personName"
      :relationship="pendingRemoval"
      :removing="removingRelationship"
      @cancel="pendingRemoval = null"
      @confirm="removeRelationship"
    />
  </section>
</template>

<style scoped>
.mobile-family {
  min-height: 100%;
  padding: 14px 12px 28px;
  background: var(--color-canvas);
}

.mobile-family__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.mobile-family__heading h2,
.mobile-family__heading p {
  margin: 0;
}

.mobile-family__heading h2 {
  font-size: 20px;
  line-height: 1.4;
}

.mobile-family__heading p {
  margin-top: 2px;
  color: var(--color-text-secondary);
  font-size: 15px;
}

.mobile-family__add {
  flex: none;
  border-radius: 8px;
  font-weight: 700;
}

.mobile-family__state {
  display: grid;
  min-height: 240px;
  place-items: center;
}

.mobile-family__state :deep(.van-loading__text),
.mobile-family__state :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

.relationship-chain {
  position: relative;
  display: grid;
  gap: 10px;
  background: transparent;
}

.relationship-chain::before {
  position: absolute;
  z-index: 0;
  top: 28px;
  bottom: 28px;
  left: 19px;
  width: 2px;
  background: #a8c9bd;
  content: '';
}

.relationship-chain::after {
  display: none;
}

.relationship-group {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.relationship-group :deep(.van-cell) {
  padding: 12px 14px;
}

.relationship-group :deep(.van-collapse-item__content) {
  padding: 0;
  color: var(--color-text);
}

.relationship-group__title {
  font-size: var(--app-font-size);
  font-weight: 700;
}

.relationship-group__count {
  display: inline-grid;
  min-width: 28px;
  height: 28px;
  margin-left: 8px;
  padding: 0 7px;
  border-radius: 8px;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-size: 15px;
  font-weight: 700;
  place-items: center;
}

.relationship-group__empty {
  margin: 0;
  padding: 14px 16px 16px;
  border-top: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  font-size: 16px;
}

.relationship-person {
  display: flex;
  min-height: 60px;
  align-items: center;
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
}

.relationship-person__link {
  display: grid;
  min-width: 0;
  min-height: 60px;
  flex: 1;
  grid-template-columns: 42px minmax(0, 1fr) 24px;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 14px;
  border: 0;
  background: transparent;
  color: var(--color-text);
  text-align: left;
}

.relationship-person__link:active,
.relationship-person__remove:active {
  background: #eef6f2;
}

.relationship-person__avatar {
  display: grid;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
  place-items: center;
}

.relationship-person__name {
  overflow-wrap: anywhere;
  font-size: var(--app-font-size);
  font-weight: 600;
}

.relationship-person__link > :last-child {
  color: var(--color-text-secondary);
}

.relationship-person__remove {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  flex: none;
  margin-right: 4px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--color-danger);
  place-items: center;
}
</style>
