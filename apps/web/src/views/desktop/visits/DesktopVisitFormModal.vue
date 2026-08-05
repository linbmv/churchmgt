<script setup lang="ts">
import type { ContactListResponseDto, VisitWorkerDto } from '@pacams/shared';
import {
  Checkbox as ACheckbox,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Textarea as ATextarea,
} from 'ant-design-vue';
import { computed, ref, watch } from 'vue';

import { useVisitForm, useVisitsApi, VISIT_TAG_OPTIONS } from '@/composables/visits';
import { useAuthStore } from '@/stores/auth';
import { notifyError, notifySuccess } from '@/utils/feedback';

type ContactRecord = ContactListResponseDto['items'][number];

const props = withDefaults(
  defineProps<{
    open: boolean;
    contacts: ContactRecord[];
    workers: VisitWorkerDto[];
    defaultSubjectIds?: string[];
  }>(),
  { defaultSubjectIds: () => [] },
);

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

const authStore = useAuthStore();
const visitsApi = useVisitsApi();
const { form, reset, toggleTag, toRequest, validate } = useVisitForm();
const saving = ref(false);
const contactOptions = computed(() =>
  [...props.contacts].sort((left, right) =>
    left.displayName.localeCompare(right.displayName, 'zh-CN'),
  ),
);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    reset({
      subjectIds: [...props.defaultSubjectIds],
      workerIds: authStore.user ? [authStore.user.id] : [],
    });
  },
);

async function save(): Promise<void> {
  const validationMessage = validate();
  if (validationMessage) {
    notifyError(validationMessage);
    return;
  }

  saving.value = true;
  try {
    await visitsApi.create(toRequest());
    notifySuccess('探访记录已创建');
    emit('saved');
    emit('close');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <a-modal
    :open="open"
    title="新建探访记录"
    :width="720"
    ok-text="保存记录"
    cancel-text="取消"
    :confirm-loading="saving"
    :mask-closable="false"
    @ok="save"
    @cancel="emit('close')"
  >
    <a-form :model="form" layout="vertical" :disabled="saving">
      <a-form-item label="被探访人" required>
        <a-select
          v-model:value="form.subjectIds"
          mode="multiple"
          show-search
          option-filter-prop="label"
          placeholder="选择一位或多位被探访人"
        >
          <a-select-option
            v-for="contact in contactOptions"
            :key="contact.id"
            :value="contact.id"
            :label="contact.displayName"
          >
            {{ contact.displayName }}
            · {{ contact.personType === 'gospel_friend' ? '福音朋友' : '正式圣徒' }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <div class="visit-form-grid">
        <a-form-item label="同行探访人" required>
          <a-select
            v-model:value="form.workerIds"
            mode="multiple"
            show-search
            option-filter-prop="label"
            placeholder="选择一位或多位探访人"
          >
            <a-select-option
              v-for="worker in workers"
              :key="worker.userId"
              :value="worker.userId"
              :label="worker.displayName"
            >
              {{ worker.displayName }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="探访日期" required>
          <a-input v-model:value="form.occurredAt" type="date" />
        </a-form-item>
      </div>

      <a-form-item label="快捷标签">
        <div class="visit-tag-options">
          <a-checkbox
            v-for="tag in VISIT_TAG_OPTIONS"
            :key="tag"
            :checked="form.tags.includes(tag)"
            @change="toggleTag(tag)"
          >
            {{ tag }}
          </a-checkbox>
        </div>
      </a-form-item>

      <a-form-item label="探访内容" required>
        <a-textarea
          v-model:value="form.summary"
          :rows="6"
          :maxlength="10000"
          show-count
          placeholder="记录近况、交通内容和需要关怀的事项"
        />
      </a-form-item>

      <a-form-item label="下次跟进日期">
        <a-input v-model:value="form.followUpAt" type="date" allow-clear />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<style scoped>
.visit-form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(180px, 0.6fr);
  gap: 0 16px;
}

.visit-tag-options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 14px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-canvas);
}
</style>
