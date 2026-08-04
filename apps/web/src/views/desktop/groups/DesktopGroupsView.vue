<script setup lang="ts">
import type { ContactListResponseDto, GroupKind, GroupTreeNodeDto } from '@pacams/shared';
import {
  CrownOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  TeamOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons-vue';
import {
  Button as AButton,
  Empty as AEmpty,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Modal as AModal,
  Select as ASelect,
  SelectOption as ASelectOption,
  Space as ASpace,
  Spin as ASpin,
  Table as ATable,
  TableColumn as ATableColumn,
  Tag as ATag,
  Tooltip as ATooltip,
  Transfer as ATransfer,
  Tree as ATree,
} from 'ant-design-vue';
import type { FormInstance } from 'ant-design-vue';
import type { TransferItem } from 'ant-design-vue/es/transfer';
import type { AntTreeNodeDropEvent } from 'ant-design-vue/es/tree';
import { computed, onMounted, reactive, ref } from 'vue';

import { useAuthStore } from '@/stores/auth';
import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';
import {
  addGroupMember,
  archiveGroup,
  createGroup,
  getGroupMembers,
  getGroupTree,
  listContacts,
  removeGroupMember,
  setGroupLeader,
  updateGroup,
  type GroupMemberDto,
} from '@/views/desktop/contacts/contactApi';

type ContactRow = ContactListResponseDto['items'][number];

interface GroupTreeItem {
  key: string;
  title: string;
  category: boolean;
  kind: GroupKind;
  memberCount: number;
  children: GroupTreeItem[];
  isLeaf?: boolean;
}

interface GroupFormState {
  name: string;
  kind: GroupKind;
  parentId: string | undefined;
}

interface ContactTransferItem extends TransferItem {
  key: string;
  title: string;
  description: string;
}

const groupKindValue = {
  District: 'district',
  Serving: 'serving',
  Gospel: 'gospel',
  Other: 'other',
} as const satisfies Record<string, GroupKind>;

const kindMeta: Array<{ kind: GroupKind; label: string; color: string }> = [
  { kind: groupKindValue.District, label: '地区小组', color: 'green' },
  { kind: groupKindValue.Serving, label: '服侍团队', color: 'blue' },
  { kind: groupKindValue.Gospel, label: '福音分组', color: 'orange' },
  { kind: groupKindValue.Other, label: '其他分组', color: 'default' },
];

const authStore = useAuthStore();
const canManage = computed(() =>
  Boolean(authStore.user?.roles.some((role) => role === 'super_admin' || role === 'admin')),
);
const canViewMembers = computed(() =>
  Boolean(
    authStore.user?.roles.some(
      (role) => role === 'super_admin' || role === 'admin' || role === 'group_leader',
    ),
  ),
);

const groups = ref<GroupTreeNodeDto[]>([]);
const treeLoading = ref(false);
const selectedKeys = ref<string[]>([]);
const expandedKeys = ref<string[]>(kindMeta.map((item) => `kind:${item.kind}`));
const activeKind = ref<GroupKind>(groupKindValue.District);
const activeGroupId = ref<string | null>(null);
const members = ref<GroupMemberDto[]>([]);
const membersLoading = ref(false);
const settingLeaderId = ref<string | null>(null);
let membersRequest = 0;

const groupModalOpen = ref(false);
const editingGroupId = ref<string | null>(null);
const groupSaving = ref(false);
const groupFormRef = ref<FormInstance>();
const groupForm = reactive<GroupFormState>({
  name: '',
  kind: groupKindValue.District,
  parentId: undefined,
});

const memberManagerOpen = ref(false);
const candidatesLoading = ref(false);
const membersSaving = ref(false);
const candidateContacts = ref<ContactRow[]>([]);
const memberTargetKeys = ref<string[]>([]);

function flattenGroups(nodes: GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return nodes.flatMap((node) => [node, ...flattenGroups(node.children)]);
}

const allGroups = computed(() => flattenGroups(groups.value));
const activeGroup = computed(
  () => allGroups.value.find((group) => group.id === activeGroupId.value) ?? null,
);

function toTreeItem(group: GroupTreeNodeDto): GroupTreeItem {
  return {
    key: `group:${group.id}`,
    title: group.name,
    category: false,
    kind: group.kind,
    memberCount: group.memberCount,
    children: group.children.map(toTreeItem),
    isLeaf: group.children.length === 0,
  };
}

const treeData = computed<GroupTreeItem[]>(() =>
  kindMeta.map((meta) => {
    const kindGroups = allGroups.value.filter((group) => group.kind === meta.kind);
    return {
      key: `kind:${meta.kind}`,
      title: meta.label,
      category: true,
      kind: meta.kind,
      memberCount: kindGroups.reduce((sum, group) => sum + group.memberCount, 0),
      children: groups.value.filter((group) => group.kind === meta.kind).map(toTreeItem),
    };
  }),
);

function kindLabel(kind: GroupKind): string {
  return kindMeta.find((item) => item.kind === kind)?.label ?? '其他分组';
}

function kindColor(kind: GroupKind): string {
  return kindMeta.find((item) => item.kind === kind)?.color ?? 'default';
}

async function loadMembers(): Promise<void> {
  const request = ++membersRequest;
  if (!activeGroupId.value || !canViewMembers.value) {
    members.value = [];
    return;
  }

  membersLoading.value = true;
  try {
    const response = await getGroupMembers(activeGroupId.value);
    if (request === membersRequest) members.value = response;
  } catch {
    if (request === membersRequest) members.value = [];
  } finally {
    if (request === membersRequest) membersLoading.value = false;
  }
}

async function loadTree(preferredGroupId?: string): Promise<void> {
  treeLoading.value = true;
  try {
    groups.value = await getGroupTree();
    const preferred = preferredGroupId
      ? allGroups.value.find((group) => group.id === preferredGroupId)
      : undefined;
    const selected = preferred ?? activeGroup.value ?? allGroups.value[0];
    if (selected) {
      activeGroupId.value = selected.id;
      activeKind.value = selected.kind;
      selectedKeys.value = [`group:${selected.id}`];
    } else {
      activeGroupId.value = null;
      selectedKeys.value = [`kind:${activeKind.value}`];
    }
  } finally {
    treeLoading.value = false;
  }
}

onMounted(async () => {
  await loadTree();
  await loadMembers();
});

function handleTreeSelect(keys: Array<string | number>): void {
  const key = String(keys[0] ?? '');
  if (!key) return;
  selectedKeys.value = [key];

  if (key.startsWith('kind:')) {
    activeKind.value = key.slice(5) as GroupKind;
    activeGroupId.value = null;
    members.value = [];
    return;
  }

  const groupId = key.slice(6);
  const group = allGroups.value.find((item) => item.id === groupId);
  if (!group) return;
  activeGroupId.value = group.id;
  activeKind.value = group.kind;
  void loadMembers();
}

function handleTreeExpand(keys: Array<string | number>): void {
  expandedKeys.value = keys.map(String);
}

function descendantIds(groupId: string): Set<string> {
  const root = allGroups.value.find((group) => group.id === groupId);
  if (!root) return new Set();
  return new Set(flattenGroups(root.children).map((group) => group.id));
}

const parentOptions = computed(() => {
  const excluded = editingGroupId.value ? descendantIds(editingGroupId.value) : new Set<string>();
  if (editingGroupId.value) excluded.add(editingGroupId.value);
  return allGroups.value.filter(
    (group) => group.kind === groupForm.kind && !excluded.has(group.id),
  );
});

function openCreateGroup(): void {
  editingGroupId.value = null;
  groupForm.name = '';
  groupForm.kind = activeGroup.value?.kind ?? activeKind.value;
  groupForm.parentId = activeGroup.value?.id;
  groupFormRef.value?.clearValidate();
  groupModalOpen.value = true;
}

function openEditGroup(): void {
  if (!activeGroup.value) return;
  editingGroupId.value = activeGroup.value.id;
  groupForm.name = activeGroup.value.name;
  groupForm.kind = activeGroup.value.kind;
  groupForm.parentId = activeGroup.value.parentId ?? undefined;
  groupFormRef.value?.clearValidate();
  groupModalOpen.value = true;
}

async function saveGroup(): Promise<void> {
  await groupFormRef.value?.validate();
  groupSaving.value = true;
  try {
    const input = {
      name: groupForm.name.trim(),
      kind: groupForm.kind,
      parentId: groupForm.parentId ?? null,
    };
    const saved = editingGroupId.value
      ? await updateGroup(editingGroupId.value, input)
      : await createGroup(input);
    notifySuccess(editingGroupId.value ? '分组已更新' : '分组已创建');
    groupModalOpen.value = false;
    await loadTree(saved.id);
    await loadMembers();
  } finally {
    groupSaving.value = false;
  }
}

function confirmDeleteGroup(): void {
  const group = activeGroup.value;
  if (!group) return;
  AModal.confirm({
    title: `删除分组“${group.name}”？`,
    content: group.memberCount
      ? `该分组目前有 ${group.memberCount} 位成员，删除后成员关系也会移除。`
      : '删除后无法在分组树中恢复。',
    okText: '删除分组',
    cancelText: '取消',
    okButtonProps: { danger: true },
    async onOk() {
      await archiveGroup(group.id);
      notifySuccess('分组已删除');
      activeGroupId.value = null;
      members.value = [];
      await loadTree();
      await loadMembers();
    },
  });
}

async function handleDrop(info: AntTreeNodeDropEvent): Promise<void> {
  if (!canManage.value) return;
  const draggedKey = String(info.dragNode.key);
  const targetKey = String(info.node.key);
  if (!draggedKey.startsWith('group:') || draggedKey === targetKey) return;

  const groupId = draggedKey.slice(6);
  const dragged = allGroups.value.find((group) => group.id === groupId);
  if (!dragged) return;

  let nextKind: GroupKind;
  let nextParentId: string | null;
  if (targetKey.startsWith('kind:')) {
    nextKind = targetKey.slice(5) as GroupKind;
    nextParentId = null;
  } else {
    const target = allGroups.value.find((group) => group.id === targetKey.slice(6));
    if (!target) return;
    nextKind = target.kind;
    nextParentId = info.dropToGap ? target.parentId : target.id;
  }

  await updateGroup(groupId, { kind: nextKind, parentId: nextParentId });
  notifySuccess('分组层级已调整');
  await loadTree(groupId);
}

async function loadAllContacts(): Promise<ContactRow[]> {
  const contacts: ContactRow[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const response = await listContacts({ page, pageSize: 100 });
    contacts.push(...response.items);
    totalPages = response.pagination.totalPages;
    page += 1;
  } while (page <= totalPages);
  return contacts;
}

function storedPhone(contact: ContactRow): string | null {
  return 'primaryPhone' in contact ? contact.primaryPhone : contact.maskedPhone;
}

function maskPhone(phone: string | null): string {
  if (!phone) return '暂无电话';
  const normalized = phone.replace(/\s+/g, '');
  if (normalized.includes('****')) return normalized;
  if (normalized.length < 7) return '****';
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

const transferData = computed<ContactTransferItem[]>(() => {
  const items = candidateContacts.value.map((contact) => ({
    key: contact.id,
    title: contact.displayName,
    description: maskPhone(storedPhone(contact)),
  }));
  const existingKeys = new Set(items.map((item) => item.key));
  for (const member of members.value) {
    if (!existingKeys.has(member.personId)) {
      items.push({ key: member.personId, title: member.displayName, description: '当前成员' });
    }
  }
  return items;
});

function renderTransferItem(item: TransferItem): string {
  return `${item.title ?? ''} · ${item.description ?? ''}`;
}

function filterTransfer(input: string, item: TransferItem): boolean {
  const keyword = input.trim().toLocaleLowerCase();
  return `${item.title ?? ''} ${item.description ?? ''}`.toLocaleLowerCase().includes(keyword);
}

function updateMemberTargets(keys: string[]): void {
  memberTargetKeys.value = keys;
}

async function openMemberManager(): Promise<void> {
  if (!activeGroup.value) return;
  memberTargetKeys.value = members.value.map((member) => member.personId);
  memberManagerOpen.value = true;
  candidatesLoading.value = true;
  try {
    candidateContacts.value = await loadAllContacts();
  } finally {
    candidatesLoading.value = false;
  }
}

async function saveMembers(): Promise<void> {
  if (!activeGroup.value) return;
  const currentIds = new Set(members.value.map((member) => member.personId));
  const nextIds = new Set(memberTargetKeys.value);
  const additions = [...nextIds].filter((id) => !currentIds.has(id));
  const removals = [...currentIds].filter((id) => !nextIds.has(id));

  membersSaving.value = true;
  try {
    await Promise.all([
      ...additions.map((personId) => addGroupMember(activeGroup.value!.id, personId)),
      ...removals.map((personId) => removeGroupMember(activeGroup.value!.id, personId)),
    ]);
    notifySuccess('分组成员已更新');
    memberManagerOpen.value = false;
    await loadMembers();
    await loadTree(activeGroup.value.id);
  } finally {
    membersSaving.value = false;
  }
}

async function makeLeader(member: GroupMemberDto): Promise<void> {
  if (!activeGroup.value || member.memberRole === 'leader') return;
  settingLeaderId.value = member.personId;
  try {
    await setGroupLeader(activeGroup.value.id, { personId: member.personId });
    notifySuccess(`${member.displayName} 已设为负责人`);
    await loadMembers();
  } finally {
    settingLeaderId.value = null;
  }
}

function confirmRemoveMember(member: GroupMemberDto): void {
  const group = activeGroup.value;
  if (!group) return;
  AModal.confirm({
    title: `从“${group.name}”移除成员？`,
    content: member.displayName,
    okText: '移除',
    cancelText: '取消',
    okButtonProps: { danger: true },
    async onOk() {
      await removeGroupMember(group.id, member.personId);
      notifySuccess('成员已移出分组');
      await loadMembers();
      await loadTree(group.id);
    },
  });
}

function memberRecord(record: Record<string, unknown>): GroupMemberDto {
  return record as unknown as GroupMemberDto;
}
</script>

<template>
  <desktop-management-shell selected="groups" title="分组管理">
    <div class="groups-workspace">
      <aside class="group-tree-panel" aria-label="分组树">
        <header class="panel-header">
          <div>
            <h1>分组结构</h1>
            <span>{{ allGroups.length }} 个分组</span>
          </div>
          <a-space :size="2">
            <a-tooltip v-if="canManage" title="新增分组">
              <a-button type="text" aria-label="新增分组" @click="openCreateGroup">
                <template #icon><plus-outlined /></template>
              </a-button>
            </a-tooltip>
            <a-tooltip title="刷新分组">
              <a-button
                type="text"
                aria-label="刷新分组"
                @click="loadTree(activeGroupId ?? undefined)"
              >
                <template #icon><reload-outlined /></template>
              </a-button>
            </a-tooltip>
          </a-space>
        </header>

        <a-spin :spinning="treeLoading">
          <a-tree
            block-node
            show-line
            :draggable="canManage"
            :tree-data="treeData"
            :selected-keys="selectedKeys"
            :expanded-keys="expandedKeys"
            @select="handleTreeSelect"
            @expand="handleTreeExpand"
            @drop="handleDrop"
          >
            <template #title="node">
              <span class="tree-node" :class="{ 'tree-node--category': node.category }">
                <span>{{ node.title }}</span>
                <span class="tree-node__count">{{ node.memberCount }}</span>
              </span>
            </template>
          </a-tree>
        </a-spin>
      </aside>

      <section class="members-panel" aria-label="分组成员">
        <template v-if="activeGroup">
          <header class="members-header">
            <div class="members-heading">
              <div>
                <h2>{{ activeGroup.name }}</h2>
                <a-space :size="6">
                  <a-tag :color="kindColor(activeGroup.kind)">{{
                    kindLabel(activeGroup.kind)
                  }}</a-tag>
                  <span>{{ members.length }} 位成员</span>
                </a-space>
              </div>
              <a-space v-if="canManage">
                <a-tooltip title="编辑分组">
                  <a-button aria-label="编辑分组" @click="openEditGroup">
                    <template #icon><edit-outlined /></template>
                  </a-button>
                </a-tooltip>
                <a-tooltip title="删除分组">
                  <a-button danger aria-label="删除分组" @click="confirmDeleteGroup">
                    <template #icon><delete-outlined /></template>
                  </a-button>
                </a-tooltip>
                <a-button type="primary" @click="openMemberManager">
                  <template #icon><user-switch-outlined /></template>
                  管理成员
                </a-button>
              </a-space>
            </div>
          </header>

          <a-table
            v-if="canViewMembers"
            row-key="personId"
            :data-source="members"
            :loading="membersLoading"
            :pagination="false"
            size="middle"
          >
            <a-table-column title="姓名" data-index="displayName" key="displayName" />
            <a-table-column title="角色" key="memberRole" :width="150">
              <template #default="{ record }">
                <a-tag :color="record.memberRole === 'leader' ? 'gold' : 'default'">
                  <crown-outlined v-if="record.memberRole === 'leader'" />
                  {{ record.memberRole === 'leader' ? '负责人' : '成员' }}
                </a-tag>
              </template>
            </a-table-column>
            <a-table-column v-if="canManage" title="操作" key="actions" :width="220">
              <template #default="{ record }">
                <a-space>
                  <a-button
                    type="link"
                    :disabled="record.memberRole === 'leader'"
                    :loading="settingLeaderId === record.personId"
                    @click="makeLeader(memberRecord(record))"
                  >
                    设为负责人
                  </a-button>
                  <a-button type="link" danger @click="confirmRemoveMember(memberRecord(record))">
                    移出分组
                  </a-button>
                </a-space>
              </template>
            </a-table-column>
          </a-table>
          <a-empty v-else description="当前账号不可查看分组成员" />
        </template>

        <a-empty v-else>
          <template #image><team-outlined class="empty-group-icon" /></template>
          <template #description>选择一个分组查看成员</template>
        </a-empty>
      </section>
    </div>

    <a-modal
      :open="groupModalOpen"
      :title="editingGroupId ? '编辑分组' : '新增分组'"
      ok-text="保存"
      cancel-text="取消"
      :confirm-loading="groupSaving"
      :mask-closable="false"
      @ok="saveGroup"
      @cancel="groupModalOpen = false"
    >
      <a-form ref="groupFormRef" :model="groupForm" layout="vertical">
        <a-form-item
          label="分组名称"
          name="name"
          :rules="[{ required: true, message: '请输入分组名称' }]"
        >
          <a-input v-model:value="groupForm.name" :maxlength="160" />
        </a-form-item>
        <a-form-item label="分类">
          <a-select v-model:value="groupForm.kind" @change="groupForm.parentId = undefined">
            <a-select-option v-for="meta in kindMeta" :key="meta.kind" :value="meta.kind">
              {{ meta.label }}
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-form-item label="上级分组">
          <a-select v-model:value="groupForm.parentId" allow-clear placeholder="无上级分组">
            <a-select-option v-for="group in parentOptions" :key="group.id" :value="group.id">
              {{ group.name }}
            </a-select-option>
          </a-select>
        </a-form-item>
      </a-form>
    </a-modal>

    <a-modal
      :open="memberManagerOpen"
      :title="`管理成员 · ${activeGroup?.name ?? ''}`"
      :width="860"
      ok-text="保存成员"
      cancel-text="取消"
      :confirm-loading="membersSaving"
      :mask-closable="false"
      @ok="saveMembers"
      @cancel="memberManagerOpen = false"
    >
      <a-spin :spinning="candidatesLoading">
        <a-transfer
          :data-source="transferData"
          :target-keys="memberTargetKeys"
          :titles="['可选联系人', '分组成员']"
          :operations="['加入', '移出']"
          :render="renderTransferItem"
          :filter-option="filterTransfer"
          :list-style="{ width: '350px', height: '430px' }"
          show-search
          search-placeholder="搜索姓名或手机号"
          @change="updateMemberTargets"
        />
      </a-spin>
    </a-modal>
  </desktop-management-shell>
</template>

<style scoped>
.groups-workspace {
  display: grid;
  min-height: calc(100vh - 112px);
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 14px;
}

.group-tree-panel,
.members-panel {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
}

.panel-header {
  display: flex;
  min-height: 66px;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 10px 16px;
  border-bottom: 1px solid var(--color-border);
}

.panel-header h1,
.panel-header span,
.members-heading h2 {
  margin: 0;
}

.panel-header h1,
.members-heading h2 {
  font-size: 17px;
  line-height: 1.4;
}

.panel-header span,
.members-heading span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.group-tree-panel :deep(.ant-spin-nested-loading),
.group-tree-panel :deep(.ant-spin-container) {
  min-height: 300px;
}

.group-tree-panel :deep(.ant-tree) {
  padding: 10px 8px 18px;
  background: transparent;
}

.group-tree-panel :deep(.ant-tree-node-content-wrapper) {
  min-height: 34px;
  padding: 4px 6px;
  line-height: 26px;
}

.tree-node {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tree-node--category {
  font-weight: 700;
}

.tree-node__count {
  min-width: 24px;
  padding: 0 6px;
  border-radius: 10px;
  background: #edf2f0;
  color: var(--color-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.members-header {
  min-height: 76px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--color-border);
}

.members-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.members-heading h2 {
  margin-bottom: 5px;
}

.members-panel :deep(.ant-table-pagination) {
  margin-right: 16px;
}

.members-panel > .ant-empty {
  margin-top: 160px;
}

.empty-group-icon {
  color: #aab8b3;
  font-size: 56px;
}

:deep(.ant-transfer) {
  justify-content: center;
}
</style>
