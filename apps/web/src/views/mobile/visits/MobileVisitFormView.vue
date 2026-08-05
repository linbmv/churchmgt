<script setup lang="ts">
import type {
  ContactListResponseDto,
  FamilyPersonDto,
  FamilyViewDto,
  VisitWorkerDto,
} from '@pacams/shared';
import {
  Button as VanButton,
  Checkbox as VanCheckbox,
  CheckboxGroup as VanCheckboxGroup,
  Empty as VanEmpty,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Popup as VanPopup,
  Search as VanSearch,
} from 'vant';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { normalizeContactSearch, useContactsApi } from '@/composables/contacts';
import { useFamilyApi } from '@/composables/family';
import { submitVisitWithOfflineFallback } from '@/composables/offline/visitQueue';
import { useVisitForm, useVisitsApi, VISIT_TAG_OPTIONS } from '@/composables/visits';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

type ContactRecord = ContactListResponseDto['items'][number];

interface SubjectOption {
  id: string;
  displayName: string;
  personType?: ContactRecord['personType'];
}

interface SpeechRecognitionResultLike {
  readonly 0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const contactsApi = useContactsApi();
const familyApi = useFamilyApi();
const visitsApi = useVisitsApi();
const defaultSubjectId = computed(() => {
  const value = route.query.subject;
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
});
const { form, reset, toggleTag, toRequest, validate } = useVisitForm();
const contacts = ref<ContactRecord[]>([]);
const familyPeople = ref<FamilyPersonDto[]>([]);
const workers = ref<VisitWorkerDto[]>([]);
const loading = ref(false);
const saving = ref(false);
const subjectPickerOpen = ref(false);
const workerPickerOpen = ref(false);
const subjectQuery = ref('');
const workerQuery = ref('');
const listening = ref(false);

const speechConstructor =
  (
    window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    }
  ).SpeechRecognition ??
  (
    window as Window & {
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    }
  ).webkitSpeechRecognition;
const speechSupported = Boolean(speechConstructor);
let recognition: SpeechRecognitionLike | null = null;

const subjectOptions = computed<SubjectOption[]>(() => {
  const byId = new Map<string, SubjectOption>();
  contacts.value.forEach((contact) => {
    byId.set(contact.id, {
      id: contact.id,
      displayName: contact.displayName,
      personType: contact.personType,
    });
  });
  familyPeople.value.forEach((person) => {
    if (!byId.has(person.id)) byId.set(person.id, person);
  });
  return [...byId.values()];
});
const subjectById = computed(() => new Map(subjectOptions.value.map((item) => [item.id, item])));
const workerById = computed(() => new Map(workers.value.map((item) => [item.userId, item])));
const selectedSubjects = computed(() =>
  form.subjectIds
    .map((id) => subjectById.value.get(id))
    .filter((item): item is SubjectOption => Boolean(item)),
);
const selectedWorkers = computed(() =>
  form.workerIds
    .map((id) => workerById.value.get(id))
    .filter((item): item is VisitWorkerDto => Boolean(item)),
);
const filteredSubjects = computed(() => {
  const keyword = normalizeContactSearch(subjectQuery.value);
  if (!keyword) return subjectOptions.value;
  return subjectOptions.value.filter(({ displayName }) =>
    normalizeContactSearch(displayName).includes(keyword),
  );
});
const filteredWorkers = computed(() => {
  const keyword = workerQuery.value.trim().toLocaleLowerCase('zh-CN');
  if (!keyword) return workers.value;
  return workers.value.filter(({ displayName }) =>
    displayName.toLocaleLowerCase('zh-CN').includes(keyword),
  );
});
const familyIds = computed(() => familyPeople.value.map(({ id }) => id));

function uniqueWorkers(items: readonly VisitWorkerDto[]): VisitWorkerDto[] {
  return [...new Map(items.map((item) => [item.userId, item])).values()];
}

function familyMembers(family: FamilyViewDto): FamilyPersonDto[] {
  if (family.household?.members.length) return family.household.members;
  return family.relationships.map(({ relatedPerson }) => relatedPerson);
}

async function loadFormOptions(): Promise<void> {
  loading.value = true;
  try {
    const [contactResponse, previousVisits] = await Promise.all([
      contactsApi.listAll({}, 500),
      visitsApi.list({}, false).catch(() => []),
    ]);
    contacts.value = contactResponse.items;

    const currentWorker = authStore.user
      ? [{ userId: authStore.user.id, displayName: authStore.user.displayName }]
      : [];
    workers.value = uniqueWorkers([
      ...currentWorker,
      ...previousVisits.flatMap((visit) => visit.workers),
    ]);

    const subjectId = defaultSubjectId.value;
    reset({
      subjectIds: subjectId ? [subjectId] : [],
      workerIds: authStore.user ? [authStore.user.id] : [],
    });

    if (subjectId) {
      try {
        const family = await familyApi.getFamily(subjectId);
        const selectedContact = contacts.value.find(({ id }) => id === subjectId);
        familyPeople.value = [
          ...new Map(
            [
              ...(selectedContact
                ? [{ id: selectedContact.id, displayName: selectedContact.displayName }]
                : []),
              ...familyMembers(family),
            ].map((person) => [person.id, person]),
          ).values(),
        ];
      } catch {
        familyPeople.value = [];
      }
    }
  } finally {
    loading.value = false;
  }
}

function selectWholeFamily(): void {
  form.subjectIds = [...new Set([...form.subjectIds, ...familyIds.value])];
  subjectPickerOpen.value = false;
}

function removeSubject(id: string): void {
  form.subjectIds = form.subjectIds.filter((current) => current !== id);
}

function removeWorker(id: string): void {
  form.workerIds = form.workerIds.filter((current) => current !== id);
}

function returnToPreviousPage(): void {
  if (route.query.from === 'contact' && defaultSubjectId.value) {
    void router.push({
      name: 'mobile-contact-detail',
      params: { id: defaultSubjectId.value },
      query: { tab: 'visits' },
    });
    return;
  }
  void router.push({ name: 'mobile-visits' });
}

function appendSpeechText(text: string): void {
  const transcript = text.trim();
  if (!transcript) return;
  form.summary = form.summary.trim() ? `${form.summary.trim()}${transcript}` : transcript;
}

function toggleSpeechInput(): void {
  if (!speechConstructor) return;
  if (listening.value) {
    recognition?.stop();
    return;
  }

  recognition = new speechConstructor();
  recognition.lang = 'zh-CN';
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.onresult = (event) => {
    const transcripts: string[] = [];
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      if (result?.[0].transcript) transcripts.push(result[0].transcript);
    }
    appendSpeechText(transcripts.join(''));
  };
  recognition.onerror = () => {
    listening.value = false;
    notifyError('语音识别失败，请重试');
  };
  recognition.onend = () => {
    listening.value = false;
  };
  recognition.start();
  listening.value = true;
}

async function submit(): Promise<void> {
  const validationMessage = validate();
  if (validationMessage) {
    notifyError(validationMessage);
    return;
  }

  saving.value = true;
  try {
    const result = await submitVisitWithOfflineFallback(toRequest());
    notifySuccess(result === 'queued' ? '网络不可用，探访记录已离线暂存' : '探访记录已保存');
    returnToPreviousPage();
  } catch (error) {
    notifyError(error instanceof Error ? error.message : '探访记录保存失败，请重试');
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void loadFormOptions().catch(() => undefined);
});

onBeforeUnmount(() => {
  recognition?.stop();
});
</script>

<template>
  <main class="visit-form-page">
    <van-nav-bar
      title="记录探访"
      left-arrow
      safe-area-inset-top
      @click-left="returnToPreviousPage"
    />

    <div v-if="loading" class="visit-form-page__loading">
      <van-loading color="var(--color-brand)" size="32">正在准备表单</van-loading>
    </div>

    <form v-else class="visit-form" @submit.prevent="submit">
      <section class="visit-form__section" aria-labelledby="subjects-title">
        <header>
          <div>
            <h1 id="subjects-title">被探访人</h1>
            <span>必填，可多选</span>
          </div>
          <button type="button" @click="subjectPickerOpen = true">
            <van-icon name="plus" size="24" />
            选择人员
          </button>
        </header>
        <div v-if="selectedSubjects.length" class="selected-people">
          <button
            v-for="person in selectedSubjects"
            :key="person.id"
            type="button"
            :aria-label="`移除${person.displayName}`"
            @click="removeSubject(person.id)"
          >
            <span>{{ person.displayName }}</span>
            <van-icon name="cross" size="21" />
          </button>
        </div>
        <p v-else class="visit-form__empty">尚未选择被探访人</p>
        <button
          v-if="familyIds.length > 1"
          class="visit-form__family"
          type="button"
          @click="selectWholeFamily"
        >
          <van-icon name="friends-o" size="25" />
          一键选择全家（{{ familyIds.length }} 人）
        </button>
      </section>

      <section class="visit-form__section" aria-labelledby="workers-title">
        <header>
          <div>
            <h2 id="workers-title">同行探访人</h2>
            <span>必填，可多选</span>
          </div>
          <button type="button" @click="workerPickerOpen = true">
            <van-icon name="plus" size="24" />
            选择人员
          </button>
        </header>
        <div v-if="selectedWorkers.length" class="selected-people">
          <button
            v-for="worker in selectedWorkers"
            :key="worker.userId"
            type="button"
            :aria-label="`移除${worker.displayName}`"
            @click="removeWorker(worker.userId)"
          >
            <span>{{ worker.displayName }}</span>
            <van-icon name="cross" size="21" />
          </button>
        </div>
        <p v-else class="visit-form__empty">尚未选择探访人</p>
      </section>

      <section class="visit-form__section visit-form__fields" aria-labelledby="details-title">
        <h2 id="details-title">探访内容</h2>
        <van-field
          v-model="form.occurredAt"
          type="date"
          label="探访日期"
          required
          input-align="right"
          aria-label="探访日期"
        />

        <div class="visit-tags">
          <span>快捷标签</span>
          <div role="group" aria-label="探访标签">
            <button
              v-for="tag in VISIT_TAG_OPTIONS"
              :key="tag"
              type="button"
              :class="{ 'visit-tag--active': form.tags.includes(tag) }"
              :aria-pressed="form.tags.includes(tag)"
              @click="toggleTag(tag)"
            >
              {{ tag }}
            </button>
          </div>
        </div>

        <div class="summary-field">
          <van-field
            v-model="form.summary"
            type="textarea"
            rows="6"
            maxlength="10000"
            show-word-limit
            autosize
            label="探访内容"
            label-align="top"
            placeholder="记录近况、交通内容和需要关怀的事项"
            required
          />
          <button
            v-if="speechSupported"
            class="speech-button"
            :class="{ 'speech-button--active': listening }"
            type="button"
            @click="toggleSpeechInput"
          >
            <van-icon :name="listening ? 'pause-circle-o' : 'volume-o'" size="26" />
            {{ listening ? '停止语音输入' : '语音输入' }}
          </button>
        </div>

        <van-field
          v-model="form.followUpAt"
          type="date"
          label="下次跟进日期"
          input-align="right"
          clearable
          aria-label="下次跟进日期"
        />
      </section>

      <div class="visit-form__submit">
        <van-button
          block
          native-type="submit"
          type="primary"
          :loading="saving"
          loading-text="正在保存"
        >
          保存探访记录
        </van-button>
      </div>
    </form>

    <van-popup
      v-model:show="subjectPickerOpen"
      class="people-picker"
      position="bottom"
      :style="{ height: '82dvh' }"
      safe-area-inset-bottom
    >
      <header class="people-picker__header">
        <h2>选择被探访人</h2>
        <button type="button" @click="subjectPickerOpen = false">完成</button>
      </header>
      <van-search v-model="subjectQuery" placeholder="搜索姓名" clearable />
      <button
        v-if="familyIds.length > 1"
        class="people-picker__family"
        type="button"
        @click="selectWholeFamily"
      >
        <van-icon name="friends-o" size="25" />
        选择全家（{{ familyIds.length }} 人）
      </button>
      <van-empty
        v-if="filteredSubjects.length === 0"
        image-size="82"
        description="没有找到联系人"
      />
      <van-checkbox-group v-else v-model="form.subjectIds" class="people-picker__list">
        <van-checkbox
          v-for="person in filteredSubjects"
          :key="person.id"
          :name="person.id"
          icon-size="26"
        >
          <strong>{{ person.displayName }}</strong>
          <span>{{ person.personType === 'gospel_friend' ? '福音朋友' : '正式圣徒' }}</span>
        </van-checkbox>
      </van-checkbox-group>
    </van-popup>

    <van-popup
      v-model:show="workerPickerOpen"
      class="people-picker"
      position="bottom"
      :style="{ height: '72dvh' }"
      safe-area-inset-bottom
    >
      <header class="people-picker__header">
        <h2>选择同行探访人</h2>
        <button type="button" @click="workerPickerOpen = false">完成</button>
      </header>
      <van-search v-model="workerQuery" placeholder="搜索探访人" clearable />
      <van-empty v-if="filteredWorkers.length === 0" image-size="82" description="没有可选探访人" />
      <van-checkbox-group v-else v-model="form.workerIds" class="people-picker__list">
        <van-checkbox
          v-for="worker in filteredWorkers"
          :key="worker.userId"
          :name="worker.userId"
          icon-size="26"
        >
          <strong>{{ worker.displayName }}</strong>
        </van-checkbox>
      </van-checkbox-group>
    </van-popup>
  </main>
</template>

<style scoped>
.visit-form-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: max(24px, env(safe-area-inset-bottom));
  background: var(--color-canvas);
}

.visit-form-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.visit-form-page :deep(.van-nav-bar__title),
.visit-form-page :deep(.van-loading__text) {
  font-size: 18px;
}

.visit-form-page__loading {
  display: grid;
  min-height: 70dvh;
  place-items: center;
}

.visit-form {
  display: grid;
  gap: 12px;
}

.visit-form__section {
  padding: 18px 16px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.visit-form__section:first-child {
  border-top: 0;
}

.visit-form__section > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.visit-form__section h1,
.visit-form__section h2,
.visit-form__section p {
  margin: 0;
}

.visit-form__section h1,
.visit-form__section h2 {
  font-size: 22px;
  line-height: 1.4;
}

.visit-form__section header span {
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-form__section header > button,
.visit-form__family {
  display: flex;
  min-height: 48px;
  align-items: center;
  gap: 5px;
  padding: 7px 10px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: #edf8f4;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.selected-people {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
}

.selected-people button {
  display: flex;
  min-height: 48px;
  align-items: center;
  gap: 5px;
  padding: 7px 10px 7px 13px;
  border: 1px solid #b9d8cd;
  border-radius: 8px;
  background: #edf8f4;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.visit-form__empty {
  margin-top: 12px !important;
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-form__family {
  width: 100%;
  justify-content: center;
  margin-top: 12px;
}

.visit-form__fields {
  padding-right: 0;
  padding-left: 0;
}

.visit-form__fields > h2 {
  padding: 0 16px 10px;
}

.visit-form__fields :deep(.van-cell) {
  padding: 14px 16px;
  border-top: 1px solid var(--color-border);
}

.visit-form__fields :deep(.van-field__label),
.visit-form__fields :deep(.van-field__control),
.visit-form__fields :deep(.van-field__word-limit) {
  color: var(--color-text);
  font-size: 18px;
}

.visit-form__fields :deep(textarea.van-field__control) {
  min-height: 150px;
  line-height: 1.7;
}

.visit-tags {
  padding: 14px 16px;
  border-top: 1px solid var(--color-border);
}

.visit-tags > span {
  font-size: 18px;
}

.visit-tags > div {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin-top: 10px;
}

.visit-tags button {
  min-height: 50px;
  padding: 8px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: 18px;
}

.visit-tags .visit-tag--active {
  border-color: var(--color-brand);
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
}

.summary-field {
  position: relative;
  border-top: 1px solid var(--color-border);
}

.summary-field :deep(.van-cell) {
  border-top: 0;
}

.speech-button {
  display: flex;
  min-height: 50px;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin: 0 16px 14px;
  padding: 8px 14px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.speech-button--active {
  border-color: var(--color-danger);
  background: #fff1f1;
  color: var(--color-danger);
}

.visit-form__submit {
  padding: 4px 16px;
}

.visit-form__submit :deep(.van-button) {
  min-height: 58px;
  border-radius: 8px;
  font-size: 20px;
  font-weight: 700;
}

.people-picker {
  display: flex;
  border-radius: 8px 8px 0 0;
  background: var(--color-surface);
  flex-direction: column;
}

.people-picker__header {
  display: flex;
  min-height: 58px;
  align-items: center;
  justify-content: space-between;
  padding: 6px 16px;
  border-bottom: 1px solid var(--color-border);
}

.people-picker__header h2 {
  margin: 0;
  font-size: 22px;
}

.people-picker__header button {
  min-width: 58px;
  min-height: 48px;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.people-picker :deep(.van-search) {
  flex: none;
  padding: 10px 12px;
}

.people-picker :deep(.van-search__content) {
  min-height: 50px;
  align-items: center;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.people-picker :deep(.van-field__control),
.people-picker :deep(.van-empty__description) {
  font-size: 18px;
}

.people-picker__family {
  display: flex;
  min-height: 52px;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin: 0 12px 8px;
  border: 1px solid var(--color-brand);
  border-radius: 8px;
  background: #edf8f4;
  color: var(--color-brand-active);
  font-size: 18px;
  font-weight: 700;
}

.people-picker__list {
  overflow-y: auto;
  min-height: 0;
  flex: 1;
}

.people-picker__list :deep(.van-checkbox) {
  display: flex;
  min-height: 62px;
  align-items: center;
  padding: 10px 16px;
  border-top: 1px solid var(--color-border);
  font-size: 18px;
}

.people-picker__list :deep(.van-checkbox__label) {
  display: flex;
  min-width: 0;
  justify-content: space-between;
  gap: 12px;
  flex: 1;
  font-size: 18px;
}

.people-picker__list :deep(.van-checkbox__label span) {
  color: var(--color-text-secondary);
}
</style>
