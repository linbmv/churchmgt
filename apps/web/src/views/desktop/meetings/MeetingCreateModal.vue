<script setup lang="ts">
import type {
  ContactListResponseDto,
  CreateMeetingRequestDto,
  GroupTreeNodeDto,
  MeetingType,
  RosterMode,
  UUID,
} from '@pacams/shared';
import {
  Alert as AAlert,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  RadioButton as ARadioButton,
  RadioGroup as ARadioGroup,
  Select as ASelect,
  SelectOption as ASelectOption,
  Spin as ASpin,
  TimePicker as ATimePicker,
  Transfer as ATransfer,
} from 'ant-design-vue';
import type { FormInstance } from 'ant-design-vue';
import type { TransferItem } from 'ant-design-vue/es/transfer';
import { computed, reactive, ref, watch } from 'vue';

import { meetingTypeLabels, rosterModeLabels, toIsoDate } from '@/composables/meetings';
import { notifyError, notifySuccess } from '@/utils/feedback';
import { listContacts } from '@/views/desktop/contacts/contactApi';

import { combineDateTime, maskPhoneText } from './meetingFormat';
import { createMeeting } from './meetingAdminApi';

type ContactRow = ContactListResponseDto['items'][number];

interface ContactTransferItem extends TransferItem {
  key: string;
  title: string;
  description: string;
}

const props = defineProps<{
  open: boolean;
  groups: GroupTreeNodeDto[];
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

interface MeetingForm {
  meetingType: MeetingType;
  title: string;
  date: string;
  time: string;
  location: string;
  speaker: string;
  scripture: string;
  theme: string;
  rosterMode: RosterMode;
  targetGroupIds: UUID[];
  inviteeIds: UUID[];
}

const formRef = ref<FormInstance>();
const saving = ref(false);
const candidatesLoading = ref(false);
const candidates = ref<ContactRow[]>([]);
let candidatesLoaded = false;

const form = reactive<MeetingForm>({
  meetingType: 'special',
  title: '',
  date: '',
  time: '09:30',
  location: '',
  speaker: '',
  scripture: '',
  theme: '',
  rosterMode: 'all',
  targetGroupIds: [],
  inviteeIds: [],
});

const isGospel = computed(() => form.meetingType === 'gospel');
const rosterModeOptions = computed<RosterMode[]>(() =>
  isGospel.value ? ['invite_list', 'open'] : ['all', 'groups'],
);

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupOptions = computed(() => flattenGroups(props.groups));

const transferData = computed<ContactTransferItem[]>(() =>
  candidates.value.map((contact) => ({
    key: contact.id,
    title: contact.displayName,
    description: maskPhoneText(
      'primaryPhone' in contact ? contact.primaryPhone : contact.maskedPhone,
    ),
  })),
);

function renderTransferItem(item: TransferItem): string {
  return `${item.title ?? ''} · ${item.description ?? ''}`;
}

function filterTransfer(input: string, item: TransferItem): boolean {
  const keyword = input.trim().toLocaleLowerCase();
  return `${item.title ?? ''} ${item.description ?? ''}`.toLocaleLowerCase().includes(keyword);
}

function updateInvitees(keys: string[]): void {
  form.inviteeIds = keys;
}

async function loadCandidates(): Promise<void> {
  if (candidatesLoaded) return;
  candidatesLoading.value = true;
  try {
    const contacts: ContactRow[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const response = await listContacts({ page, pageSize: 100 });
      contacts.push(...response.items);
      totalPages = response.pagination.totalPages;
      page += 1;
    } while (page <= totalPages);
    candidates.value = contacts;
    candidatesLoaded = true;
  } finally {
    candidatesLoading.value = false;
  }
}

watch(
  () => form.meetingType,
  () => {
    form.rosterMode = isGospel.value ? 'invite_list' : 'all';
    form.targetGroupIds = [];
    form.inviteeIds = [];
  },
);

watch(
  () => form.rosterMode,
  (mode) => {
    if (mode === 'invite_list') void loadCandidates();
  },
);

function resetForm(): void {
  form.meetingType = 'special';
  form.title = '';
  form.date = toIsoDate(new Date());
  form.time = '09:30';
  form.location = '';
  form.speaker = '';
  form.scripture = '';
  form.theme = '';
  form.rosterMode = 'all';
  form.targetGroupIds = [];
  form.inviteeIds = [];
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

  if (form.rosterMode === 'groups' && form.targetGroupIds.length === 0) {
    notifyError('指定小组模式需至少选择一个分组');
    return;
  }
  if (form.rosterMode === 'invite_list' && form.inviteeIds.length === 0) {
    notifyError('邀请名单模式需至少选择一位受邀人');
    return;
  }

  saving.value = true;
  try {
    const input: CreateMeetingRequestDto = {
      meetingType: form.meetingType,
      title: form.title.trim(),
      scheduledAt: combineDateTime(form.date, form.time),
      location: form.location.trim() || null,
      speaker: form.speaker.trim() || null,
      scripture: form.scripture.trim() || null,
      theme: form.theme.trim() || null,
      rosterMode: form.rosterMode,
      ...(form.rosterMode === 'groups' ? { targetGroupIds: [...form.targetGroupIds] } : {}),
      ...(form.rosterMode === 'invite_list' ? { inviteeIds: [...form.inviteeIds] } : {}),
    };
    await createMeeting(input);
    notifySuccess('聚会场次已创建');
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
    title="创建聚会场次"
    :width="form.rosterMode === 'invite_list' ? 860 : 620"
    ok-text="创建"
    cancel-text="取消"
    :confirm-loading="saving"
    :mask-closable="false"
    @ok="save"
    @cancel="emit('close')"
  >
    <a-form ref="formRef" :model="form" layout="vertical" :disabled="saving">
      <div class="form-grid">
        <a-form-item label="聚会类型">
          <a-select v-model:value="form.meetingType">
            <a-select-option
              v-for="(label, type) in meetingTypeLabels"
              :key="type"
              :value="type"
            >
              {{ label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item
          label="聚会标题"
          name="title"
          :rules="[{ required: true, message: '请输入聚会标题' }]"
        >
          <a-input v-model:value="form.title" :maxlength="300" placeholder="例如：秋季福音聚会" />
        </a-form-item>
      </div>

      <div class="form-grid">
        <a-form-item
          label="聚会日期"
          name="date"
          :rules="[{ required: true, message: '请选择聚会日期' }]"
        >
          <a-input v-model:value="form.date" type="date" />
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

      <div class="form-grid">
        <a-form-item label="聚会地点">
          <a-input v-model:value="form.location" :maxlength="200" placeholder="选填" />
        </a-form-item>
        <a-form-item label="讲员">
          <a-input v-model:value="form.speaker" :maxlength="100" placeholder="选填" />
        </a-form-item>
      </div>

      <div class="form-grid">
        <a-form-item label="经文">
          <a-input v-model:value="form.scripture" :maxlength="200" placeholder="选填" />
        </a-form-item>
        <a-form-item label="主题">
          <a-input v-model:value="form.theme" :maxlength="200" placeholder="选填" />
        </a-form-item>
      </div>

      <a-form-item label="应到名单模式">
        <a-radio-group v-model:value="form.rosterMode" button-style="solid">
          <a-radio-button v-for="mode in rosterModeOptions" :key="mode" :value="mode">
            {{ rosterModeLabels[mode] }}
          </a-radio-button>
        </a-radio-group>
      </a-form-item>

      <a-form-item v-if="form.rosterMode === 'groups'" label="目标分组">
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

      <a-form-item v-if="form.rosterMode === 'invite_list'" label="邀请名单">
        <a-spin :spinning="candidatesLoading">
          <a-transfer
            :data-source="transferData"
            :target-keys="form.inviteeIds"
            :titles="['可选联系人', '受邀名单']"
            :operations="['加入', '移出']"
            :render="renderTransferItem"
            :filter-option="filterTransfer"
            :list-style="{ width: '365px', height: '360px' }"
            show-search
            search-placeholder="搜索姓名或手机号"
            @change="updateInvitees"
          />
        </a-spin>
      </a-form-item>

      <a-alert
        v-if="form.rosterMode === 'open'"
        type="info"
        show-icon
        message="开放登记模式：现场通过“快速登记”录入新朋友，自动建档为福音朋友"
      />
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
