<script setup lang="ts">
import type { GroupTreeNodeDto, MeetingType, UUID } from '@pacams/shared';
import {
  Checkbox as ACheckbox,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Switch as ASwitch,
  TimePicker as ATimePicker,
} from 'ant-design-vue';
import type { FormInstance } from 'ant-design-vue';
import { computed, reactive, ref, watch } from 'vue';

import { meetingTypeLabels } from '@/composables/meetings';
import { notifySuccess } from '@/utils/feedback';

import { weekdayLabels } from './meetingFormat';
import {
  createSeries,
  updateSeries,
  type MeetingSeriesRecord,
  type SeriesRecurrenceFrequency,
} from './meetingAdminApi';

const props = defineProps<{
  open: boolean;
  series: MeetingSeriesRecord | null;
  groups: GroupTreeNodeDto[];
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

interface SeriesForm {
  name: string;
  meetingType: MeetingType;
  freq: SeriesRecurrenceFrequency;
  weekday: number;
  monthDay: number;
  time: string;
  location: string;
  targetGroupIds: UUID[];
  active: boolean;
  syncFutureMeetings: boolean;
}

const seriesTypeOptions: MeetingType[] = ['sunday', 'prayer', 'small_group', 'special'];

const freqLabels: Record<SeriesRecurrenceFrequency, string> = {
  weekly: '每周',
  biweekly: '每两周',
  monthly: '每月',
};

const formRef = ref<FormInstance>();
const saving = ref(false);

const form = reactive<SeriesForm>({
  name: '',
  meetingType: 'sunday',
  freq: 'weekly',
  weekday: 0,
  monthDay: 1,
  time: '09:30',
  location: '',
  targetGroupIds: [],
  active: true,
  syncFutureMeetings: true,
});

const isEditing = computed(() => props.series !== null);
const title = computed(() => (isEditing.value ? '编辑聚会系列' : '新建聚会系列'));

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupOptions = computed(() => flattenGroups(props.groups));
const monthDayOptions = Array.from({ length: 31 }, (_, index) => index + 1);

function resetForm(): void {
  const series = props.series;
  form.name = series?.name ?? '';
  form.meetingType = series?.meetingType ?? 'sunday';
  form.freq = series?.recurrence.freq ?? 'weekly';
  if (series?.recurrence.freq === 'monthly') {
    form.monthDay = series.recurrence.day;
    form.weekday = 0;
  } else {
    form.weekday = series?.recurrence.day ?? 0;
    form.monthDay = 1;
  }
  form.time = series?.recurrence.time ?? '09:30';
  form.location = series?.location ?? '';
  form.targetGroupIds = [...(series?.targetGroupIds ?? [])];
  form.active = series?.active ?? true;
  form.syncFutureMeetings = true;
  formRef.value?.clearValidate();
}

watch(
  () => props.open,
  (open) => {
    if (open) resetForm();
  },
);

async function save(): Promise<void> {
  await formRef.value?.validate();
  saving.value = true;
  try {
    const recurrence = {
      freq: form.freq,
      day: form.freq === 'monthly' ? form.monthDay : form.weekday,
      time: form.time,
    };
    const common = {
      name: form.name.trim(),
      meetingType: form.meetingType,
      recurrence,
      location: form.location.trim() || null,
      targetGroupIds: [...form.targetGroupIds],
      active: form.active,
    };

    if (props.series) {
      await updateSeries(props.series.id, {
        ...common,
        syncFutureMeetings: form.syncFutureMeetings,
      });
      notifySuccess('聚会系列已更新');
    } else {
      await createSeries(common);
      notifySuccess('聚会系列已创建，未来 8 周场次已生成');
    }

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
    :title="title"
    :width="620"
    ok-text="保存"
    cancel-text="取消"
    :confirm-loading="saving"
    :mask-closable="false"
    @ok="save"
    @cancel="emit('close')"
  >
    <a-form ref="formRef" :model="form" layout="vertical" :disabled="saving">
      <a-form-item
        label="系列名称"
        name="name"
        :rules="[{ required: true, message: '请输入系列名称' }]"
      >
        <a-input v-model:value="form.name" :maxlength="160" placeholder="例如：主日聚会" />
      </a-form-item>

      <div class="form-grid">
        <a-form-item label="聚会类型">
          <a-select v-model:value="form.meetingType">
            <a-select-option v-for="type in seriesTypeOptions" :key="type" :value="type">
              {{ meetingTypeLabels[type] }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="重复频率">
          <a-select v-model:value="form.freq">
            <a-select-option
              v-for="(label, freq) in freqLabels"
              :key="freq"
              :value="freq"
            >
              {{ label }}
            </a-select-option>
          </a-select>
        </a-form-item>
      </div>

      <div class="form-grid">
        <a-form-item v-if="form.freq === 'monthly'" label="每月日期">
          <a-select v-model:value="form.monthDay">
            <a-select-option v-for="day in monthDayOptions" :key="day" :value="day">
              {{ day }} 日
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item v-else label="星期">
          <a-select v-model:value="form.weekday">
            <a-select-option
              v-for="(label, index) in weekdayLabels"
              :key="index"
              :value="index"
            >
              {{ label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="聚会时间">
          <a-time-picker
            v-model:value="form.time"
            class="time-picker"
            format="HH:mm"
            value-format="HH:mm"
            :minute-step="5"
            :allow-clear="false"
            placeholder="选择时间"
          />
        </a-form-item>
      </div>

      <a-form-item label="聚会地点">
        <a-input v-model:value="form.location" :maxlength="200" placeholder="选填" />
      </a-form-item>

      <a-form-item label="目标分组" extra="不选则默认面向全体人员">
        <a-select
          v-model:value="form.targetGroupIds"
          mode="multiple"
          allow-clear
          option-filter-prop="label"
          placeholder="选择一个或多个分组"
        >
          <a-select-option
            v-for="group in groupOptions"
            :key="group.id"
            :value="group.id"
            :label="group.name"
          >
            {{ group.name }}
          </a-select-option>
        </a-select>
      </a-form-item>

      <a-form-item label="启用状态">
        <a-switch
          v-model:checked="form.active"
          checked-children="启用"
          un-checked-children="停用"
        />
      </a-form-item>

      <a-form-item v-if="isEditing">
        <a-checkbox v-model:checked="form.syncFutureMeetings">
          同步更新未来场次（未开始的场次将按新规则调整）
        </a-checkbox>
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<style scoped>
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 16px;
}

.time-picker {
  width: 100%;
}
</style>
