<script setup lang="ts">
import type {
  ContactImportConfirmRequestDto,
  ContactImportPreviewRowDto,
  ContactImportRowDto,
  DuplicateDetectionRule,
  GroupTreeNodeDto,
  PersonType,
} from '@pacams/shared';
import { InboxOutlined } from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Checkbox as ACheckbox,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Result as AResult,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Statistic as AStatistic,
  Step as AStep,
  Steps as ASteps,
  Table as ATable,
  Tag as ATag,
  UploadDragger as AUploadDragger,
} from 'ant-design-vue';
import type { UploadFile, UploadProps } from 'ant-design-vue';
import { computed, ref, watch } from 'vue';

import { notifyError, notifySuccess } from '@/utils/feedback';

import { confirmContactImport, type ContactImportResult, previewContactImport } from './contactApi';

const duplicateDetectionRuleValue = {
  SameName: 'same_name',
  SameNameAndBirthDate: 'same_name_and_birth_date',
} as const satisfies Record<string, DuplicateDetectionRule>;

const personTypeValue = {
  Member: 'member',
  GospelFriend: 'gospel_friend',
} as const satisfies Record<string, PersonType>;

interface PreviewEditorRow extends ContactImportPreviewRowDto {
  key: number;
  skip: boolean;
}

const props = defineProps<{
  open: boolean;
  groups: GroupTreeNodeDto[];
}>();

const emit = defineEmits<{
  close: [];
  imported: [];
}>();

const currentStep = ref(0);
const fileList = ref<UploadFile[]>([]);
const selectedFile = ref<File | null>(null);
const duplicateRule = ref<DuplicateDetectionRule>(duplicateDetectionRuleValue.SameNameAndBirthDate);
const previewing = ref(false);
const importing = ref(false);
const previewRows = ref<PreviewEditorRow[]>([]);
const result = ref<ContactImportResult | null>(null);

const columns = [
  { title: '行', key: 'rowNumber', width: 58, fixed: 'left' as const },
  { title: '跳过', key: 'skip', width: 64, fixed: 'left' as const },
  { title: '姓名', key: 'displayName', width: 130 },
  { title: '性别', key: 'gender', width: 92 },
  { title: '类型', key: 'personType', width: 120 },
  { title: '出生日期', key: 'birthDate', width: 138 },
  { title: '受浸日期', key: 'baptismDate', width: 138 },
  { title: '手机号', key: 'phone', width: 150 },
  { title: '邮箱', key: 'email', width: 190 },
  { title: '分组', key: 'groupNames', width: 180 },
  { title: '检查结果', key: 'status', width: 230, fixed: 'right' as const },
];

const activeRows = computed(() => previewRows.value.filter((row) => !row.skip));
const skippedRows = computed(() => previewRows.value.filter((row) => row.skip));

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const knownGroupNames = computed(
  () => new Set(flattenGroups(props.groups).map((group) => group.name)),
);
const hasBlockingRows = computed(() => activeRows.value.some((row) => rowStatus(row).length > 0));

function reset(): void {
  currentStep.value = 0;
  fileList.value = [];
  selectedFile.value = null;
  duplicateRule.value = duplicateDetectionRuleValue.SameNameAndBirthDate;
  previewRows.value = [];
  result.value = null;
}

watch(
  () => props.open,
  (open) => {
    if (open) reset();
  },
);

const beforeUpload: UploadProps['beforeUpload'] = (file) => {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    notifyError('请选择 .xlsx 文件');
    fileList.value = [];
    selectedFile.value = null;
    return false;
  }
  fileList.value = [file];
  selectedFile.value = file;
  return false;
};

function removeFile(): boolean {
  fileList.value = [];
  selectedFile.value = null;
  return true;
}

async function createPreview(): Promise<void> {
  if (!selectedFile.value) {
    notifyError('请先选择 xlsx 文件');
    return;
  }

  previewing.value = true;
  try {
    const response = await previewContactImport(selectedFile.value, duplicateRule.value);
    previewRows.value = response.rows.map((row) => ({
      ...row,
      data: { ...row.data, groupNames: [...row.data.groupNames] },
      key: row.rowNumber,
      skip: row.isDuplicate || row.validationErrors.length > 0,
    }));
    currentStep.value = 1;
  } finally {
    previewing.value = false;
  }
}

function previewRecord(row: Record<string, unknown>): PreviewEditorRow {
  return row as unknown as PreviewEditorRow;
}

function groupNamesValue(record: Record<string, unknown>): string {
  return previewRecord(record).data.groupNames.join('、');
}

function updateGroupNames(record: Record<string, unknown>, value: string): void {
  previewRecord(record).data.groupNames = value
    .split(/[、,，]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function rowStatus(record: Record<string, unknown>): string[] {
  const row = previewRecord(record);
  const messages: string[] = [];
  if (!row.data.displayName.trim()) messages.push('姓名为必填项');
  if (!Object.values(personTypeValue).includes(row.data.personType)) {
    messages.push('联系人类型无效');
  }
  if (
    row.validationErrors.includes('出生日期格式无效') &&
    !/^\d{4}-\d{2}-\d{2}$/.test(row.data.birthDate ?? '')
  ) {
    messages.push('出生日期格式无效');
  }
  if (
    row.validationErrors.includes('受浸日期格式无效') &&
    !/^\d{4}-\d{2}-\d{2}$/.test(row.data.baptismDate ?? '')
  ) {
    messages.push('受浸日期格式无效');
  }
  if (row.data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.data.email)) {
    messages.push('邮箱格式无效');
  }
  for (const groupName of row.data.groupNames) {
    if (!knownGroupNames.value.has(groupName)) messages.push(`分组不存在：${groupName}`);
  }
  return messages;
}

function isCurrentDuplicate(record: Record<string, unknown>): boolean {
  const row = previewRecord(record);
  return row.duplicateMatches.some((match) => {
    if (match.displayName !== row.data.displayName.trim()) return false;
    return row.duplicateDetectionRule === duplicateDetectionRuleValue.SameName
      ? true
      : Boolean(row.data.birthDate) && match.birthDate === row.data.birthDate;
  });
}

function duplicateNames(record: Record<string, unknown>): string {
  const row = previewRecord(record);
  return row.duplicateMatches
    .filter((match) => match.displayName === row.data.displayName.trim())
    .map((item) => item.displayName)
    .join('、');
}

function previewRowClass(record: Record<string, unknown>): string {
  return isCurrentDuplicate(record) ? 'import-row--duplicate' : '';
}

async function confirmImport(): Promise<void> {
  if (hasBlockingRows.value) {
    notifyError('请修正错误行或勾选跳过');
    return;
  }

  const request: ContactImportConfirmRequestDto = {
    duplicateDetectionRule: duplicateRule.value,
    rows: previewRows.value.map((row) => ({
      rowNumber: row.rowNumber,
      data: row.data as ContactImportRowDto,
      action: row.skip ? 'skip' : 'import',
    })),
  };

  importing.value = true;
  try {
    result.value = await confirmContactImport(request);
    currentStep.value = 2;
    notifySuccess('联系人导入已完成');
    emit('imported');
  } finally {
    importing.value = false;
  }
}

function close(): void {
  if (!previewing.value && !importing.value) emit('close');
}
</script>

<template>
  <a-modal
    :open="open"
    title="批量导入联系人"
    :width="1160"
    :footer="null"
    :mask-closable="false"
    @cancel="close"
  >
    <a-steps :current="currentStep" class="import-steps">
      <a-step title="上传 xlsx" />
      <a-step title="预览纠错" />
      <a-step title="导入结果" />
    </a-steps>

    <section v-if="currentStep === 0" class="import-upload">
      <a-form-item label="重复检测规则">
        <a-select v-model:value="duplicateRule" class="duplicate-rule">
          <a-select-option value="same_name_and_birth_date">同名且生日相同</a-select-option>
          <a-select-option value="same_name">仅同名</a-select-option>
        </a-select>
      </a-form-item>

      <a-upload-dragger
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        :file-list="fileList"
        :multiple="false"
        :before-upload="beforeUpload"
        @remove="removeFile"
      >
        <p class="ant-upload-drag-icon"><inbox-outlined /></p>
        <p class="ant-upload-text">点击或拖入 xlsx 联系人文件</p>
        <p class="ant-upload-hint">单次导入一个文件</p>
      </a-upload-dragger>
    </section>

    <section v-else-if="currentStep === 1" class="import-preview">
      <div class="import-preview__summary">
        <span>共 {{ previewRows.length }} 行</span>
        <span>准备导入 {{ activeRows.length }} 行</span>
        <span>跳过 {{ skippedRows.length }} 行</span>
      </div>
      <a-alert
        v-if="hasBlockingRows"
        type="error"
        show-icon
        message="存在未跳过的错误行，请修正后再导入"
      />
      <a-table
        class="preview-table"
        :columns="columns"
        :data-source="previewRows"
        :pagination="false"
        :scroll="{ x: 1560, y: 430 }"
        :row-class-name="previewRowClass"
        size="small"
        bordered
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'rowNumber'">
            {{ record.rowNumber }}
          </template>
          <template v-else-if="column.key === 'skip'">
            <a-checkbox v-model:checked="record.skip" aria-label="跳过此行" />
          </template>
          <template v-else-if="column.key === 'displayName'">
            <a-input v-model:value="record.data.displayName" size="small" />
          </template>
          <template v-else-if="column.key === 'gender'">
            <a-select v-model:value="record.data.gender" size="small" allow-clear>
              <a-select-option value="male">男</a-select-option>
              <a-select-option value="female">女</a-select-option>
              <a-select-option value="other">其他</a-select-option>
            </a-select>
          </template>
          <template v-else-if="column.key === 'personType'">
            <a-select v-model:value="record.data.personType" size="small">
              <a-select-option :value="personTypeValue.Member">会友</a-select-option>
              <a-select-option :value="personTypeValue.GospelFriend">福音朋友</a-select-option>
            </a-select>
          </template>
          <template v-else-if="column.key === 'birthDate'">
            <a-input v-model:value="record.data.birthDate" type="date" size="small" />
          </template>
          <template v-else-if="column.key === 'baptismDate'">
            <a-input v-model:value="record.data.baptismDate" type="date" size="small" />
          </template>
          <template v-else-if="column.key === 'phone'">
            <a-input v-model:value="record.data.phone" size="small" />
          </template>
          <template v-else-if="column.key === 'email'">
            <a-input v-model:value="record.data.email" type="email" size="small" />
          </template>
          <template v-else-if="column.key === 'groupNames'">
            <a-input
              :value="groupNamesValue(record)"
              size="small"
              @update:value="updateGroupNames(record, $event)"
            />
          </template>
          <template v-else-if="column.key === 'status'">
            <a-space direction="vertical" :size="2">
              <a-tag v-if="isCurrentDuplicate(record)" color="orange">
                重复：{{ duplicateNames(record) || '已存在联系人' }}
              </a-tag>
              <a-tag v-for="error in rowStatus(record)" :key="error" color="red">
                {{ error }}
              </a-tag>
              <a-tag
                v-if="!isCurrentDuplicate(record) && rowStatus(record).length === 0"
                color="green"
              >
                可导入
              </a-tag>
            </a-space>
          </template>
        </template>
      </a-table>
    </section>

    <section v-else class="import-result">
      <a-result
        :status="result?.failed ? 'warning' : 'success'"
        :title="result?.failed ? '导入完成，部分行失败' : '导入完成'"
      >
        <template #extra>
          <div class="result-statistics">
            <a-statistic title="成功导入" :value="result?.imported ?? 0" />
            <a-statistic title="已跳过" :value="result?.skipped ?? 0" />
            <a-statistic title="失败" :value="result?.failed ?? 0" />
          </div>
          <ul v-if="result?.errors.length" class="result-errors">
            <li v-for="error in result.errors" :key="`${error.rowNumber}-${error.message}`">
              第 {{ error.rowNumber }} 行：{{ error.message }}
            </li>
          </ul>
        </template>
      </a-result>
    </section>

    <footer class="import-footer">
      <a-space>
        <a-button v-if="currentStep < 2" :disabled="previewing || importing" @click="close">
          取消
        </a-button>
        <a-button v-if="currentStep === 1" :disabled="importing" @click="currentStep = 0">
          上一步
        </a-button>
        <a-button
          v-if="currentStep === 0"
          type="primary"
          :loading="previewing"
          :disabled="!selectedFile"
          @click="createPreview"
        >
          生成预览
        </a-button>
        <a-button
          v-else-if="currentStep === 1"
          type="primary"
          :loading="importing"
          :disabled="hasBlockingRows"
          @click="confirmImport"
        >
          确认导入 {{ activeRows.length }} 行
        </a-button>
        <a-button v-else type="primary" @click="close">完成</a-button>
      </a-space>
    </footer>
  </a-modal>
</template>

<style scoped>
.import-steps {
  margin-bottom: 24px;
  padding: 0 80px;
}

.import-upload {
  max-width: 720px;
  margin: 0 auto;
}

.duplicate-rule {
  width: 260px;
}

.import-preview__summary {
  display: flex;
  gap: 22px;
  margin-bottom: 12px;
  color: var(--color-text-secondary);
}

.import-preview > .ant-alert {
  margin-bottom: 12px;
}

.preview-table :deep(.import-row--duplicate > td) {
  background: #fff7e6 !important;
}

.preview-table :deep(.ant-select),
.preview-table :deep(.ant-input) {
  width: 100%;
}

.result-statistics {
  display: flex;
  justify-content: center;
  gap: 72px;
}

.result-errors {
  max-width: 680px;
  margin: 24px auto 0;
  padding: 16px 16px 16px 38px;
  border: 1px solid #ffccc7;
  border-radius: 6px;
  background: #fff2f0;
  text-align: left;
}

.import-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
}
</style>
