<script setup lang="ts">
import type {
  ContactListResponseDto,
  CreateRelationshipResponseDto,
  RelationshipType,
  SpouseConflictWarningResponseDto,
} from '@pacams/shared';
import { RelationshipType as RelationshipTypeValue } from '@pacams/shared';
import {
  Button as VanButton,
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Empty as VanEmpty,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Popup as VanPopup,
  Radio as VanRadio,
  RadioGroup as VanRadioGroup,
  Search as VanSearch,
  Step as VanStep,
  Steps as VanSteps,
} from 'vant';
import { computed, ref, watch } from 'vue';

import { isSpouseConflictError, useFamilyApi } from '@/composables/family';
import { useContactSearch } from '@/composables/contacts';
import { notifyError } from '@/utils/feedback';

type ContactCandidate = ContactListResponseDto['items'][number];

interface RelationshipOption {
  type: RelationshipType;
  label: string;
  description: string;
}

const props = defineProps<{
  show: boolean;
  subjectId: string;
  subjectName: string;
  excludedPersonIds: string[];
}>();

const emit = defineEmits<{
  close: [];
  created: [response: CreateRelationshipResponseDto];
  conflict: [conflict: SpouseConflictWarningResponseDto, relatedPerson: ContactCandidate];
}>();

const relationshipOptions = computed<RelationshipOption[]>(() => [
  {
    type: RelationshipTypeValue.Spouse,
    label: '配偶',
    description: '双方将自动建立配偶关系',
  },
  {
    type: RelationshipTypeValue.Parent,
    label: '子女',
    description: `${props.subjectName} 是对方的父母`,
  },
  {
    type: RelationshipTypeValue.Child,
    label: '父母',
    description: `对方是 ${props.subjectName} 的父母`,
  },
  {
    type: RelationshipTypeValue.Sibling,
    label: '兄弟姊妹',
    description: '双方将自动建立兄弟姊妹关系',
  },
]);

const familyApi = useFamilyApi();
const { query, debouncedQuery } = useContactSearch('', 300);
const step = ref(0);
const candidates = ref<ContactCandidate[]>([]);
const selectedPerson = ref<ContactCandidate | null>(null);
const selectedType = ref<RelationshipType>();
const searching = ref(false);
const submitting = ref(false);
let latestSearch = 0;

async function searchContacts(): Promise<void> {
  if (!props.show || step.value !== 0) return;

  const request = ++latestSearch;
  searching.value = true;
  try {
    const response = await familyApi.searchContacts(debouncedQuery.value);
    if (request !== latestSearch) return;

    const excluded = new Set([props.subjectId, ...props.excludedPersonIds]);
    candidates.value = response.items.filter(({ id }) => !excluded.has(id));
  } catch {
    if (request === latestSearch) candidates.value = [];
  } finally {
    if (request === latestSearch) searching.value = false;
  }
}

function reset(): void {
  latestSearch += 1;
  query.value = '';
  step.value = 0;
  candidates.value = [];
  selectedPerson.value = null;
  selectedType.value = undefined;
  searching.value = false;
  submitting.value = false;
}

function requestClose(): void {
  if (!submitting.value) emit('close');
}

function selectPerson(person: ContactCandidate): void {
  selectedPerson.value = person;
  selectedType.value = undefined;
  step.value = 1;
}

function goBack(): void {
  if (step.value === 1) {
    step.value = 0;
    return;
  }
  requestClose();
}

async function submitRelationship(): Promise<void> {
  const relatedPerson = selectedPerson.value;
  const type = selectedType.value;
  if (!relatedPerson || !type || submitting.value) return;

  submitting.value = true;
  try {
    const response = await familyApi.createRelationship({
      subjectId: props.subjectId,
      relatedId: relatedPerson.id,
      type,
    });
    emit('created', response);
  } catch (error) {
    if (isSpouseConflictError(error)) {
      emit('conflict', error.data, relatedPerson);
      return;
    }
    notifyError(error instanceof Error ? error.message : '添加家庭关系失败');
  } finally {
    submitting.value = false;
  }
}

watch(
  () => props.show,
  (show) => {
    if (show) {
      reset();
      void searchContacts();
    }
  },
);

watch(debouncedQuery, () => {
  void searchContacts();
});
</script>

<template>
  <van-popup
    :show="show"
    class="add-relationship-sheet"
    position="bottom"
    :style="{ height: '92dvh' }"
    safe-area-inset-bottom
    close-on-popstate
    @click-overlay="requestClose"
  >
    <van-nav-bar
      :title="step === 0 ? '选择联系人' : '选择关系类型'"
      left-arrow
      @click-left="goBack"
    />

    <van-steps :active="step" active-color="var(--color-brand)">
      <van-step>选择联系人</van-step>
      <van-step>选择关系</van-step>
    </van-steps>

    <div v-if="step === 0" class="relationship-step relationship-step--people">
      <van-search
        v-model="query"
        class="relationship-search"
        placeholder="输入姓名、全拼或拼音首字母"
        clearable
        autofocus
      />

      <div v-if="searching" class="relationship-step__state">
        <van-loading color="var(--color-brand)" size="30">正在查找联系人</van-loading>
      </div>
      <van-empty
        v-else-if="candidates.length === 0"
        class="relationship-step__state"
        image-size="82"
        description="没有可添加的联系人"
      />
      <van-cell-group v-else class="candidate-list">
        <van-cell
          v-for="person in candidates"
          :key="person.id"
          :title="person.displayName"
          is-link
          clickable
          @click="selectPerson(person)"
        >
          <template #icon>
            <span class="candidate-list__avatar" aria-hidden="true">
              {{ person.displayName.trim().charAt(0) || '人' }}
            </span>
          </template>
        </van-cell>
      </van-cell-group>
    </div>

    <div v-else class="relationship-step relationship-step--type">
      <div class="selected-person">
        <span class="selected-person__avatar" aria-hidden="true">
          {{ selectedPerson?.displayName.trim().charAt(0) || '人' }}
        </span>
        <div>
          <span>正在关联</span>
          <strong>{{ selectedPerson?.displayName }}</strong>
        </div>
      </div>

      <van-radio-group v-model="selectedType" class="relationship-options">
        <label
          v-for="option in relationshipOptions"
          :key="option.type"
          class="relationship-option"
          :class="{ 'relationship-option--selected': selectedType === option.type }"
        >
          <van-radio :name="option.type" icon-size="24" />
          <span>
            <strong>{{ option.label }}</strong>
            <small>{{ option.description }}</small>
          </span>
        </label>
      </van-radio-group>

      <div class="relationship-step__actions">
        <van-button block plain type="primary" :disabled="submitting" @click="goBack">
          重新选人
        </van-button>
        <van-button
          block
          type="primary"
          :disabled="!selectedType"
          :loading="submitting"
          loading-text="正在添加"
          @click="submitRelationship"
        >
          确认添加
        </van-button>
      </div>
    </div>
  </van-popup>
</template>

<style scoped>
.add-relationship-sheet {
  display: flex;
  max-height: 760px;
  border-radius: 8px 8px 0 0;
  background: var(--color-canvas);
  flex-direction: column;
}

.add-relationship-sheet :deep(.van-nav-bar__content) {
  min-height: 54px;
}

.add-relationship-sheet :deep(.van-nav-bar__title) {
  font-size: 20px;
}

.add-relationship-sheet :deep(.van-step__title) {
  font-size: 15px;
}

.relationship-step {
  min-height: 0;
  flex: 1;
}

.relationship-step--people {
  display: flex;
  overflow: hidden;
  flex-direction: column;
}

.relationship-search {
  flex: none;
  padding: 12px;
  background: var(--color-surface);
}

.relationship-search :deep(.van-search__content) {
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
}

.relationship-search :deep(.van-field__control) {
  font-size: var(--app-font-size);
}

.relationship-step__state {
  display: grid;
  min-height: 220px;
  flex: 1;
  place-items: center;
}

.relationship-step__state :deep(.van-loading__text),
.relationship-step__state :deep(.van-empty__description) {
  font-size: var(--font-size-standard);
}

.candidate-list {
  overflow-y: auto;
  min-height: 0;
  flex: 1;
}

.candidate-list :deep(.van-cell) {
  min-height: 64px;
  align-items: center;
  font-size: var(--app-font-size);
}

.candidate-list__avatar,
.selected-person__avatar {
  display: grid;
  width: 42px;
  height: 42px;
  margin-right: 12px;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
  place-items: center;
}

.relationship-step--type {
  overflow-y: auto;
  padding: 14px 12px max(24px, env(safe-area-inset-bottom));
}

.selected-person {
  display: flex;
  align-items: center;
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.selected-person span,
.selected-person strong {
  display: block;
}

.selected-person span {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.selected-person strong {
  margin-top: 2px;
  font-size: 21px;
}

.relationship-options {
  display: grid;
  gap: 10px;
  margin-top: 12px;
}

.relationship-option {
  display: flex;
  min-height: 72px;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 2px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.relationship-option--selected {
  border-color: var(--color-brand);
  background: #eef6f2;
}

.relationship-option strong,
.relationship-option small {
  display: block;
}

.relationship-option strong {
  font-size: var(--app-font-size);
}

.relationship-option small {
  margin-top: 2px;
  color: var(--color-text-secondary);
  font-size: 15px;
  line-height: 1.45;
}

.relationship-step__actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
  margin-top: 16px;
}

.relationship-step__actions :deep(.van-button) {
  min-height: 52px;
  border-radius: 8px;
  font-size: var(--app-font-size);
  font-weight: 700;
}
</style>
