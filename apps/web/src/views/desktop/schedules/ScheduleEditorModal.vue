<script setup lang="ts">
import type { CreateScheduleDto, ScheduleStatus, ServiceType } from '@pacams/shared';
import { DeleteOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Textarea as ATextarea,
} from 'ant-design-vue';
import { computed, reactive, ref, watch } from 'vue';

import {
  SCHEDULE_STATUS_LABELS,
  SERVICE_TYPE_LABELS,
  type ServiceScheduleDto,
  useSchedulesApi,
} from '@/composables/schedules';
import { notifySuccess } from '@/utils/feedback';

interface SchedulePersonOption {
  id: string;
  displayName: string;
}

interface ScheduleEditorSeed {
  date: string;
  serviceType: ServiceType;
  position: string;
}

const props = withDefaults(
  defineProps<{
    open: boolean;
    people: readonly SchedulePersonOption[];
    peopleLoadFailed?: boolean;
    peopleLoading?: boolean;
    schedule?: ServiceScheduleDto | null;
    seed?: ScheduleEditorSeed | null;
  }>(),
  {
    peopleLoadFailed: false,
    peopleLoading: false,
    schedule: null,
    seed: null,
  },
);

const emit = defineEmits<{
  removed: [];
  'retry-people': [];
  saved: [schedule: ServiceScheduleDto];
  'update:open': [open: boolean];
}>();

const schedulesApi = useSchedulesApi();
const saving = ref(false);
const deleting = ref(false);
const form = reactive({
  date: '',
  serviceType: 'sunday_morning' as ServiceType,
  position: '',
  personId: undefined as string | undefined,
  status: 'pending' as ScheduleStatus,
  notes: '',
});

const editing = computed(() => Boolean(props.schedule));
const title = computed(() => (editing.value ? '编辑排班' : '新增排班'));
const canSubmit = computed(
  () => Boolean(form.date && form.serviceType && form.position.trim()) && !saving.value,
);

function resetForm(): void {
  const schedule = props.schedule;
  if (schedule) {
    form.date = schedule.date;
    form.serviceType = schedule.serviceType;
    form.position = schedule.position;
    form.personId = schedule.personId ?? undefined;
    form.status = schedule.status;
    form.notes = schedule.notes ?? '';
    return;
  }

  form.date = props.seed?.date ?? '';
  form.serviceType = props.seed?.serviceType ?? 'sunday_morning';
  form.position = props.seed?.position ?? '';
  form.personId = undefined;
  form.status = 'pending';
  form.notes = '';
}

watch(
  [() => props.open, () => props.schedule, () => props.seed],
  ([open]) => {
    if (open) resetForm();
  },
  { immediate: true },
);

function close(): void {
  if (saving.value || deleting.value) return;
  emit('update:open', false);
}

async function save(): Promise<void> {
  if (!canSubmit.value) return;

  saving.value = true;
  try {
    let saved: ServiceScheduleDto;
    if (props.schedule) {
      saved = await schedulesApi.update(props.schedule.id, {
        personId: form.personId ?? null,
        status: form.status,
        notes: form.notes.trim(),
      });
      notifySuccess('排班已更新');
    } else {
      const input: CreateScheduleDto = {
        date: form.date,
        serviceType: form.serviceType,
        position: form.position.trim(),
      };
      if (form.personId) input.personId = form.personId;
      if (form.notes.trim()) input.notes = form.notes.trim();
      saved = await schedulesApi.create(input);
      notifySuccess('排班已创建');
    }

    emit('saved', saved);
    emit('update:open', false);
  } finally {
    saving.value = false;
  }
}

function requestDelete(): void {
  const schedule = props.schedule;
  if (!schedule) return;

  AModal.confirm({
    title: '删除这项排班？',
    content: `${schedule.date} · ${SERVICE_TYPE_LABELS[schedule.serviceType]} · ${schedule.position}`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      deleting.value = true;
      try {
        await schedulesApi.remove(schedule.id);
        notifySuccess('排班已删除');
        emit('removed');
        emit('update:open', false);
      } finally {
        deleting.value = false;
      }
    },
  });
}
</script>

<template>
  <a-modal
    :open="open"
    :title="title"
    :mask-closable="false"
    :keyboard="!saving && !deleting"
    width="560px"
    @cancel="close"
  >
    <a-alert
      v-if="peopleLoadFailed"
      class="people-alert"
      type="warning"
      show-icon
      message="同工名单加载失败，仍可先建立空缺排班。"
    >
      <template #action>
        <a-button size="small" @click="emit('retry-people')">重试</a-button>
      </template>
    </a-alert>

    <a-form layout="vertical" @submit.prevent="save">
      <div class="form-grid">
        <a-form-item label="日期" required>
          <a-input
            v-model:value="form.date"
            type="date"
            :disabled="editing"
            aria-label="排班日期"
          />
        </a-form-item>

        <a-form-item label="场次" required>
          <a-select v-model:value="form.serviceType" :disabled="editing">
            <a-select-option
              v-for="(label, value) in SERVICE_TYPE_LABELS"
              :key="value"
              :value="value"
            >
              {{ label }}
            </a-select-option>
          </a-select>
        </a-form-item>
      </div>

      <a-form-item label="岗位" required>
        <a-input
          v-model:value="form.position"
          :disabled="editing"
          :maxlength="80"
          placeholder="例如：敬拜、司琴、接待"
        />
      </a-form-item>

      <a-form-item label="服侍同工">
        <a-select
          v-model:value="form.personId"
          allow-clear
          show-search
          option-filter-prop="label"
          :loading="peopleLoading"
          placeholder="留空即标记为空缺"
        >
          <a-select-option
            v-for="person in people"
            :key="person.id"
            :value="person.id"
            :label="person.displayName"
          >
            {{ person.displayName }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item v-if="editing" label="状态">
        <a-select v-model:value="form.status">
          <a-select-option
            v-for="(label, value) in SCHEDULE_STATUS_LABELS"
            :key="value"
            :value="value"
          >
            {{ label }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="备注">
        <a-textarea
          v-model:value="form.notes"
          :rows="3"
          :maxlength="500"
          show-count
          placeholder="可填写集合时间、预备事项等"
        />
      </a-form-item>
    </a-form>

    <template #footer>
      <div class="modal-footer">
        <a-button
          v-if="editing"
          danger
          :loading="deleting"
          :disabled="saving"
          @click="requestDelete"
        >
          <template #icon><delete-outlined /></template>
          删除
        </a-button>
        <span class="modal-footer__spacer" />
        <a-button :disabled="saving || deleting" @click="close">取消</a-button>
        <a-button type="primary" :loading="saving" :disabled="!canSubmit" @click="save">
          {{ editing ? '保存修改' : '创建排班' }}
        </a-button>
      </div>
    </template>
  </a-modal>
</template>

<style scoped>
.people-alert {
  margin-bottom: 18px;
}

.form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
}

.modal-footer {
  display: flex;
  align-items: center;
  gap: 8px;
}

.modal-footer__spacer {
  flex: 1;
}
</style>
