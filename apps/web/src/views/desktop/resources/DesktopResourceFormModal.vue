<script setup lang="ts">
import {
  ResourceLinkKind,
  ResourceType,
  type CreateResourceRequestDto,
  type MeetingListItemDto,
  type ResourceCardDto,
  type ResourceLinkInputDto,
  type ResourceVisibility,
} from '@pacams/shared';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons-vue';
import {
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Radio as ARadio,
  RadioGroup as ARadioGroup,
  Select as ASelect,
  SelectOption as ASelectOption,
  Textarea as ATextarea,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { reactive, ref, watch } from 'vue';

import {
  isSafeExternalUrl,
  RESOURCE_LINK_KIND_OPTIONS,
  RESOURCE_TYPE_OPTIONS,
  useResourcesApi,
} from '@/composables/resources';
import { notifyError, notifySuccess } from '@/utils/feedback';

interface EditableLink extends ResourceLinkInputDto {
  clientKey: string;
  label: string;
}

interface ResourceFormState {
  title: string;
  resourceType: ResourceType;
  speakerAuthor: string;
  resourceDate: string;
  scripture: string;
  summary: string;
  tags: string[];
  visibility: ResourceVisibility;
  meetingId: string | undefined;
  links: EditableLink[];
}

const props = defineProps<{
  open: boolean;
  resource: ResourceCardDto | null;
  meetings: MeetingListItemDto[];
}>();

const emit = defineEmits<{
  close: [];
  saved: [];
}>();

const resourcesApi = useResourcesApi();
const saving = ref(false);
let nextLinkKey = 0;

function newLink(): EditableLink {
  nextLinkKey += 1;
  return {
    clientKey: `resource-link-${nextLinkKey}`,
    kind: ResourceLinkKind.Transcript,
    url: '',
    label: '',
  };
}

const form = reactive<ResourceFormState>({
  title: '',
  resourceType: ResourceType.Sermon,
  speakerAuthor: '',
  resourceDate: '',
  scripture: '',
  summary: '',
  tags: [],
  visibility: 'all',
  meetingId: undefined,
  links: [newLink()],
});

function resetForm(): void {
  const resource = props.resource;
  form.title = resource?.title ?? '';
  form.resourceType = resource?.resourceType ?? ResourceType.Sermon;
  form.speakerAuthor = resource?.speakerAuthor ?? '';
  form.resourceDate = resource?.resourceDate ?? '';
  form.scripture = resource?.scripture ?? '';
  form.summary = resource?.summary ?? '';
  form.tags = resource ? [...resource.tags] : [];
  form.visibility = resource?.visibility ?? 'all';
  form.meetingId = resource?.meetingId ?? undefined;
  form.links = resource?.links.length
    ? resource.links.map((link) => ({
        clientKey: `resource-link-${++nextLinkKey}`,
        id: link.id,
        kind: link.kind,
        url: link.url,
        label: link.label ?? '',
      }))
    : [newLink()];
}

watch(
  () => props.open,
  (open) => {
    if (open) resetForm();
  },
);

function addLink(): void {
  form.links.push(newLink());
}

function removeLink(index: number): void {
  form.links.splice(index, 1);
}

function meetingLabel(meeting: MeetingListItemDto): string {
  const date = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(meeting.scheduledAt));
  return `${meeting.title} · ${date}`;
}

function buildInput(): CreateResourceRequestDto | null {
  const title = form.title.trim();
  if (!title) {
    notifyError('请填写资源标题');
    return null;
  }

  const activeLinks = form.links.filter((link) => link.url.trim() || link.label.trim());
  if (activeLinks.some((link) => !link.url.trim())) {
    notifyError('请补全链接地址或删除空白链接');
    return null;
  }
  if (activeLinks.some((link) => !isSafeExternalUrl(link.url.trim()))) {
    notifyError('链接地址必须是有效的 http 或 https 地址');
    return null;
  }

  return {
    title,
    resourceType: form.resourceType,
    speakerAuthor: form.speakerAuthor.trim() || null,
    resourceDate: form.resourceDate || null,
    scripture: form.scripture.trim() || null,
    summary: form.summary.trim() || null,
    tags: [...new Set(form.tags.map((tag) => tag.trim()).filter(Boolean))],
    visibility: form.visibility,
    meetingId: form.meetingId || null,
    links: activeLinks.map((link) => ({
      ...(link.id ? { id: link.id } : {}),
      kind: link.kind,
      url: link.url.trim(),
      label: link.label.trim() || null,
    })),
  };
}

async function save(): Promise<void> {
  const input = buildInput();
  if (!input) return;

  saving.value = true;
  try {
    if (props.resource) {
      await resourcesApi.update(props.resource.id, input);
      notifySuccess('资源已更新');
    } else {
      await resourcesApi.create(input);
      notifySuccess('资源已创建');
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
    :title="resource ? '编辑资源' : '新建资源'"
    :width="860"
    ok-text="保存"
    cancel-text="取消"
    :confirm-loading="saving"
    :mask-closable="false"
    @ok="save"
    @cancel="emit('close')"
  >
    <a-form :model="form" layout="vertical" :disabled="saving">
      <div class="resource-form-grid">
        <a-form-item class="resource-form-grid__wide" label="标题" required>
          <a-input v-model:value="form.title" :maxlength="300" placeholder="输入资源标题" />
        </a-form-item>
        <a-form-item label="资源类型" required>
          <a-select v-model:value="form.resourceType">
            <a-select-option
              v-for="option in RESOURCE_TYPE_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="讲员/作者">
          <a-input v-model:value="form.speakerAuthor" :maxlength="300" />
        </a-form-item>
        <a-form-item label="日期">
          <a-input v-model:value="form.resourceDate" type="date" />
        </a-form-item>
        <a-form-item label="经文">
          <a-input v-model:value="form.scripture" :maxlength="1000" />
        </a-form-item>
        <a-form-item label="可见范围">
          <a-radio-group v-model:value="form.visibility">
            <a-radio value="all">全教会可见</a-radio>
            <a-radio value="workers">仅同工可见</a-radio>
          </a-radio-group>
        </a-form-item>
        <a-form-item label="关联聚会场次">
          <a-select
            v-model:value="form.meetingId"
            allow-clear
            show-search
            option-filter-prop="label"
            placeholder="搜索聚会名称或日期"
          >
            <a-select-option
              v-for="meeting in meetings"
              :key="meeting.id"
              :value="meeting.id"
              :label="meetingLabel(meeting)"
            >
              {{ meetingLabel(meeting) }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item class="resource-form-grid__wide" label="标签">
          <a-select
            v-model:value="form.tags"
            mode="tags"
            :max-tag-count="8"
            placeholder="输入标签后按回车"
          />
        </a-form-item>
        <a-form-item class="resource-form-grid__wide" label="简介摘要">
          <a-textarea v-model:value="form.summary" :rows="3" :maxlength="10000" show-count />
        </a-form-item>
      </div>

      <section class="resource-links" aria-labelledby="resource-links-title">
        <header>
          <h3 id="resource-links-title">外部链接</h3>
          <a-button type="dashed" @click="addLink">
            <template #icon><plus-outlined /></template>
            添加链接
          </a-button>
        </header>
        <div v-if="form.links.length" class="resource-links__rows">
          <div v-for="(link, index) in form.links" :key="link.clientKey" class="resource-link-row">
            <a-select v-model:value="link.kind" aria-label="链接形式">
              <a-select-option
                v-for="option in RESOURCE_LINK_KIND_OPTIONS"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </a-select-option>
            </a-select>
            <a-input v-model:value="link.url" placeholder="https://..." aria-label="链接地址" />
            <a-input
              v-model:value="link.label"
              :maxlength="160"
              placeholder="自定义名称"
              aria-label="链接名称"
            />
            <a-tooltip title="删除链接">
              <a-button danger type="text" aria-label="删除链接" @click="removeLink(index)">
                <template #icon><delete-outlined /></template>
              </a-button>
            </a-tooltip>
          </div>
        </div>
      </section>
    </a-form>
  </a-modal>
</template>

<style scoped>
.resource-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}

.resource-form-grid__wide {
  grid-column: 1 / -1;
}

.resource-links {
  padding-top: 4px;
  border-top: 1px solid var(--color-border);
}

.resource-links > header {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.resource-links h3 {
  margin: 0;
  font-size: 16px;
}

.resource-links__rows {
  display: grid;
  gap: 8px;
}

.resource-link-row {
  display: grid;
  grid-template-columns: 130px minmax(260px, 1fr) 180px 36px;
  gap: 8px;
  align-items: center;
}
</style>
