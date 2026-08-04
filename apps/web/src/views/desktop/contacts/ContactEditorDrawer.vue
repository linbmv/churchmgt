<script setup lang="ts">
import type {
  ContactDetailDto,
  ContactPhoneInputDto,
  CreateContactRequestDto,
  GroupTreeNodeDto,
  PersonType,
  UpdateContactRequestDto,
} from '@pacams/shared';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Col as ACol,
  Divider as ADivider,
  Drawer as ADrawer,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Radio as ARadio,
  Row as ARow,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Textarea as ATextarea,
} from 'ant-design-vue';
import type { FormInstance } from 'ant-design-vue';
import { computed, reactive, ref, watch } from 'vue';

import { notifySuccess } from '@/utils/feedback';

import { createContact, getContact, updateContact } from './contactApi';

const personTypeValue = {
  Member: 'member',
  GospelFriend: 'gospel_friend',
} as const satisfies Record<string, PersonType>;

interface PhoneEditor extends ContactPhoneInputDto {
  key: number;
  label: string;
  isPrimary: boolean;
}

interface EditorForm {
  displayName: string;
  gender: string;
  personType: PersonType;
  groupIds: string[];
  phones: PhoneEditor[];
  birthDate: string;
  email: string;
  address: string;
  addressDetail: string;
  baptismDate: string;
  salvationSummary: string;
  spiritualStatus: string;
  notes: string;
}

const props = defineProps<{
  open: boolean;
  contactId: string | null;
  groups: GroupTreeNodeDto[];
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

const formRef = ref<FormInstance>();
const loading = ref(false);
const saving = ref(false);
const rowVersion = ref(0);
const sensitiveAvailable = ref(true);
let phoneKey = 0;

const form = reactive<EditorForm>({
  displayName: '',
  gender: '',
  personType: personTypeValue.Member,
  groupIds: [],
  phones: [],
  birthDate: '',
  email: '',
  address: '',
  addressDetail: '',
  baptismDate: '',
  salvationSummary: '',
  spiritualStatus: '',
  notes: '',
});

const title = computed(() => (props.contactId ? '编辑联系人' : '新增联系人'));

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const groupOptions = computed(() => flattenGroups(props.groups));

function makePhone(phone = '', label = '', isPrimary = false): PhoneEditor {
  return { key: ++phoneKey, phone, label, isPrimary };
}

function resetForm(): void {
  form.displayName = '';
  form.gender = '';
  form.personType = personTypeValue.Member;
  form.groupIds = [];
  form.phones = [makePhone('', '手机', true)];
  form.birthDate = '';
  form.email = '';
  form.address = '';
  form.addressDetail = '';
  form.baptismDate = '';
  form.salvationSummary = '';
  form.spiritualStatus = '';
  form.notes = '';
  rowVersion.value = 0;
  sensitiveAvailable.value = true;
  formRef.value?.clearValidate();
}

function applyDetail(detail: ContactDetailDto): void {
  form.displayName = detail.displayName;
  form.gender = detail.gender ?? '';
  form.personType = detail.personType;
  form.groupIds = detail.groupIds;
  rowVersion.value = detail.rowVersion;
  form.phones = detail.phones.length
    ? detail.phones.map((phone) => ({
        id: phone.id,
        key: ++phoneKey,
        phone: phone.phone,
        label: phone.label ?? '',
        isPrimary: phone.isPrimary,
      }))
    : [makePhone('', '手机', true)];
  form.birthDate = detail.privateProfile?.birthDate ?? '';
  form.email = detail.privateProfile?.email ?? '';
  form.address = detail.privateProfile?.address ?? '';
  form.addressDetail = detail.privateProfile?.addressDetail ?? '';
  form.baptismDate = detail.pastoralProfile?.baptismDate ?? '';
  form.salvationSummary = detail.pastoralProfile?.salvationSummary ?? '';
  form.spiritualStatus = detail.pastoralProfile?.spiritualStatus ?? '';
  form.notes = detail.pastoralProfile?.notes ?? '';
}

async function loadContact(): Promise<void> {
  resetForm();
  if (!props.contactId) return;

  loading.value = true;
  try {
    const detail = await getContact(props.contactId);
    form.displayName = detail.displayName;
    form.gender = detail.gender ?? '';
    form.personType = detail.personType;
    form.groupIds = detail.groupIds;
    rowVersion.value = detail.rowVersion;
    if ('phones' in detail) {
      sensitiveAvailable.value = true;
      applyDetail(detail);
    } else {
      sensitiveAvailable.value = false;
      form.phones = [];
    }
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.open, props.contactId] as const,
  ([open]) => {
    if (open) {
      void loadContact();
    }
  },
);

function addPhone(): void {
  form.phones.push(makePhone('', '', form.phones.length === 0));
}

function removePhone(index: number): void {
  const removedPrimary = form.phones[index]?.isPrimary ?? false;
  form.phones.splice(index, 1);
  if (removedPrimary && form.phones[0]) {
    form.phones[0].isPrimary = true;
  }
}

function setPrimaryPhone(index: number): void {
  form.phones.forEach((phone, phoneIndex) => {
    phone.isPrimary = phoneIndex === index;
  });
}

function normalizedPhones(): ContactPhoneInputDto[] {
  const phones = form.phones.filter((phone) => phone.phone.trim());
  if (phones.length && !phones.some((phone) => phone.isPrimary)) {
    phones[0]!.isPrimary = true;
  }
  return phones.map((phone) => {
    const result: ContactPhoneInputDto = {
      phone: phone.phone.trim(),
      label: phone.label.trim() || null,
      isPrimary: phone.isPrimary,
    };
    if (phone.id) result.id = phone.id;
    return result;
  });
}

function sensitiveFields() {
  return {
    phones: normalizedPhones(),
    privateProfile: {
      birthDate: form.birthDate || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      addressDetail: form.addressDetail.trim() || null,
    },
    pastoralProfile: {
      baptismDate: form.baptismDate || null,
      salvationSummary: form.salvationSummary.trim() || null,
      spiritualStatus: form.spiritualStatus.trim() || null,
      notes: form.notes.trim() || null,
    },
  };
}

async function save(): Promise<void> {
  await formRef.value?.validate();
  saving.value = true;
  try {
    const common = {
      displayName: form.displayName.trim(),
      gender: form.gender || null,
      personType: form.personType,
      groupIds: [...form.groupIds],
    };

    if (props.contactId) {
      const input: UpdateContactRequestDto = {
        row_version: rowVersion.value,
        ...common,
      };
      if (sensitiveAvailable.value) Object.assign(input, sensitiveFields());
      await updateContact(props.contactId, input);
    } else {
      const input: CreateContactRequestDto = {
        ...common,
        ...sensitiveFields(),
      };
      await createContact(input);
    }

    notifySuccess(props.contactId ? '联系人已更新' : '联系人已新增');
    emit('saved');
    emit('close');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <a-drawer
    :open="open"
    :title="title"
    :width="720"
    :closable="!saving"
    :mask-closable="!saving"
    @close="emit('close')"
  >
    <a-form
      ref="formRef"
      :model="form"
      layout="vertical"
      :disabled="loading || saving"
      @finish="save"
    >
      <a-row :gutter="16">
        <a-col :span="12">
          <a-form-item
            label="姓名"
            name="displayName"
            :rules="[{ required: true, message: '请输入姓名' }]"
          >
            <a-input v-model:value="form.displayName" :maxlength="80" />
          </a-form-item>
        </a-col>
        <a-col :span="6">
          <a-form-item label="性别">
            <a-select v-model:value="form.gender" allow-clear>
              <a-select-option value="male">男</a-select-option>
              <a-select-option value="female">女</a-select-option>
              <a-select-option value="other">其他</a-select-option>
            </a-select>
          </a-form-item>
        </a-col>
        <a-col :span="6">
          <a-form-item label="联系人类型">
            <a-select v-model:value="form.personType">
              <a-select-option value="member">会友</a-select-option>
              <a-select-option value="gospel_friend">福音朋友</a-select-option>
            </a-select>
          </a-form-item>
        </a-col>
      </a-row>

      <a-form-item label="所属分组">
        <a-select
          v-model:value="form.groupIds"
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

      <template v-if="sensitiveAvailable">
        <a-divider orientation="left">手机号</a-divider>
        <div v-for="(phone, index) in form.phones" :key="phone.key" class="phone-row">
          <a-radio :checked="phone.isPrimary" @change="setPrimaryPhone(index)">主号</a-radio>
          <a-input v-model:value="phone.phone" placeholder="手机号" :maxlength="30" />
          <a-input v-model:value="phone.label" placeholder="标签，如：手机" :maxlength="30" />
          <a-button
            type="text"
            danger
            :disabled="form.phones.length === 1"
            aria-label="删除手机号"
            @click="removePhone(index)"
          >
            <template #icon><delete-outlined /></template>
          </a-button>
        </div>
        <a-button type="dashed" block @click="addPhone">
          <template #icon><plus-outlined /></template>
          添加手机号
        </a-button>

        <a-divider orientation="left">个人信息</a-divider>
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="出生日期">
              <a-input v-model:value="form.birthDate" type="date" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="邮箱">
              <a-input v-model:value="form.email" type="email" />
            </a-form-item>
          </a-col>
        </a-row>
        <a-form-item label="住址">
          <a-input v-model:value="form.address" :maxlength="200" />
        </a-form-item>
        <a-form-item label="详细地址">
          <a-input v-model:value="form.addressDetail" :maxlength="300" />
        </a-form-item>

        <a-divider orientation="left">牧养信息</a-divider>
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="受浸日期">
              <a-input v-model:value="form.baptismDate" type="date" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="灵命状态">
              <a-input v-model:value="form.spiritualStatus" :maxlength="100" />
            </a-form-item>
          </a-col>
        </a-row>
        <a-form-item label="得救见证摘要">
          <a-input v-model:value="form.salvationSummary" :maxlength="1000" />
        </a-form-item>
        <a-form-item label="备注">
          <a-textarea v-model:value="form.notes" :rows="3" :maxlength="2000" />
        </a-form-item>
      </template>
      <a-alert
        v-else
        type="info"
        show-icon
        message="敏感信息当前保持脱敏，保存时不会覆盖这些字段"
      />
    </a-form>

    <template #footer>
      <div class="drawer-footer">
        <a-space>
          <a-button :disabled="saving" @click="emit('close')">取消</a-button>
          <a-button type="primary" :loading="saving" :disabled="loading" @click="save">
            保存
          </a-button>
        </a-space>
      </div>
    </template>
  </a-drawer>
</template>

<style scoped>
.phone-row {
  display: grid;
  grid-template-columns: 72px minmax(180px, 1fr) 150px 36px;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.drawer-footer {
  display: flex;
  justify-content: flex-end;
}
</style>
