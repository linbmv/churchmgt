<script setup lang="ts">
import { FOLLOWUP_STAGES, type FollowupStage } from '@pacams/shared';
import {
  ClockCircleOutlined,
  DragOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Empty as AEmpty,
  Input as AInput,
  Select as ASelect,
  SelectOption as ASelectOption,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  FOLLOWUP_STAGE_META,
  describeFollowupApiError,
  followupDwellLabel,
  followupWorkerLabel,
  type FollowupBoardDto,
  type FollowupPersonDto,
  type FollowupStageColumnDto,
  type OverdueFollowupDto,
  useFollowupApi,
} from '@/composables/followup';
import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

function emptyBoard(): FollowupBoardDto {
  return {
    stages: FOLLOWUP_STAGES.map((stage) => ({ stage, count: 0, people: [] })),
    total: 0,
  };
}

const router = useRouter();
const followupApi = useFollowupApi();
const board = ref<FollowupBoardDto>(emptyBoard());
const overdueContacts = ref<OverdueFollowupDto[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);
const overdueError = ref<string | null>(null);
const moveError = ref<string | null>(null);
const searchText = ref('');
const draggingPersonId = ref<string | null>(null);
const dragOverStage = ref<FollowupStage | null>(null);
const movingPersonId = ref<string | null>(null);
let latestRequest = 0;

const overdueByPersonId = computed(
  () => new Map(overdueContacts.value.map((item) => [item.personId, item])),
);

const visibleStages = computed<FollowupStageColumnDto[]>(() => {
  const query = searchText.value.trim().toLocaleLowerCase('zh-CN');
  return board.value.stages.map((lane) => {
    const people = query
      ? lane.people.filter((person) =>
          [
            person.displayName,
            ...person.groupNames,
            ...person.responsibleWorkers.map((worker) => worker.displayName),
          ]
            .join('\n')
            .toLocaleLowerCase('zh-CN')
            .includes(query),
        )
      : lane.people;
    return { ...lane, people, count: people.length };
  });
});

const visibleTotal = computed(() =>
  visibleStages.value.reduce((total, lane) => total + lane.people.length, 0),
);

async function loadFollowups(showError = true): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;
  loadError.value = null;
  overdueError.value = null;

  const [boardResult, overdueResult] = await Promise.allSettled([
    followupApi.getBoard({}, showError),
    followupApi.getOverdueContacts(false),
  ]);
  if (request !== latestRequest) return;

  if (boardResult.status === 'fulfilled') {
    board.value = boardResult.value;
  } else {
    board.value = emptyBoard();
    loadError.value = describeFollowupApiError(boardResult.reason, '加载新人跟进看板');
  }

  if (overdueResult.status === 'fulfilled') {
    overdueContacts.value = overdueResult.value;
  } else {
    overdueContacts.value = [];
    overdueError.value = describeFollowupApiError(overdueResult.reason, '加载超期跟进');
  }
  loading.value = false;
}

function stageMeta(stage: FollowupStage) {
  return FOLLOWUP_STAGE_META[stage];
}

function overdueFor(personId: string): OverdueFollowupDto | undefined {
  return overdueByPersonId.value.get(personId);
}

function workerNames(person: FollowupPersonDto): string[] {
  return person.responsibleWorkers.map((worker) => worker.displayName);
}

function groupLabel(person: FollowupPersonDto): string {
  return person.groupNames.length > 0 ? person.groupNames.join('、') : '未加入分组';
}

function overdueDescription(item: OverdueFollowupDto): string {
  const parts: string[] = [];
  if (item.thresholdDays !== null) parts.push(`阶段阈值 ${item.thresholdDays} 天`);
  if (item.overdueDays !== null) parts.push(`已超出 ${item.overdueDays} 天`);
  return parts.length > 0 ? parts.join('，') : '服务端报告该人员已超期';
}

function findPerson(personId: string): FollowupPersonDto | null {
  for (const lane of board.value.stages) {
    const person = lane.people.find((candidate) => candidate.personId === personId);
    if (person) return person;
  }
  return null;
}

function applyConfirmedMove(person: FollowupPersonDto, targetStage: FollowupStage): void {
  const moved: FollowupPersonDto = {
    ...person,
    stage: targetStage,
    dwellDays: 0,
    stageChangedAt: new Date().toISOString(),
  };
  board.value = {
    total: board.value.total,
    stages: board.value.stages.map((lane) => {
      const people = lane.people.filter((candidate) => candidate.personId !== person.personId);
      if (lane.stage === targetStage) people.push(moved);
      return { ...lane, people, count: people.length };
    }),
  };
  overdueContacts.value = overdueContacts.value.filter(
    (candidate) => candidate.personId !== person.personId,
  );
}

async function refreshOverdueState(): Promise<void> {
  try {
    overdueContacts.value = await followupApi.getOverdueContacts(false);
    overdueError.value = null;
  } catch (error) {
    overdueContacts.value = [];
    overdueError.value = describeFollowupApiError(error, '加载超期跟进');
  }
}

async function movePerson(person: FollowupPersonDto, targetStage: FollowupStage): Promise<void> {
  if (person.stage === targetStage || movingPersonId.value) return;

  movingPersonId.value = person.personId;
  moveError.value = null;
  try {
    await followupApi.updateStage(person.personId, targetStage);
    applyConfirmedMove(person, targetStage);
    notifySuccess(`已将${person.displayName}移动到“${stageMeta(targetStage).label}”`);
    await refreshOverdueState();
  } catch (error) {
    moveError.value = describeFollowupApiError(error, `移动${person.displayName}的跟进阶段`);
  } finally {
    movingPersonId.value = null;
  }
}

function requestStageMove(person: FollowupPersonDto, value: unknown): void {
  if (typeof value === 'string' && FOLLOWUP_STAGES.some((stage) => stage === value)) {
    void movePerson(person, value as FollowupStage);
  }
}

function handleDragStart(event: DragEvent, person: FollowupPersonDto): void {
  if (movingPersonId.value) {
    event.preventDefault();
    return;
  }
  draggingPersonId.value = person.personId;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', person.personId);
  }
}

function handleDragOver(event: DragEvent, targetStage: FollowupStage): void {
  const person = draggingPersonId.value ? findPerson(draggingPersonId.value) : null;
  if (!person || person.stage === targetStage || movingPersonId.value) return;
  event.preventDefault();
  dragOverStage.value = targetStage;
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
}

function handleDragEnd(): void {
  draggingPersonId.value = null;
  dragOverStage.value = null;
}

function handleDrop(event: DragEvent, targetStage: FollowupStage): void {
  event.preventDefault();
  const personId = event.dataTransfer?.getData('text/plain') || draggingPersonId.value;
  dragOverStage.value = null;
  if (!personId) return;
  const person = findPerson(personId);
  if (person) void movePerson(person, targetStage);
}

function openContact(personId: string): void {
  void router.push({ name: 'desktop-contact-detail', params: { id: personId } });
}

onMounted(() => {
  void loadFollowups();
});
</script>

<template>
  <desktop-management-shell selected="followup" title="新人跟进看板">
    <section class="followup-overview" aria-label="新人跟进摘要">
      <article>
        <team-outlined />
        <div>
          <span>跟进总人数</span>
          <strong>{{ board.total }}</strong>
        </div>
      </article>
      <article class="followup-overview__overdue">
        <exclamation-circle-outlined />
        <div>
          <span>已超期</span>
          <strong>{{ overdueContacts.length }}</strong>
        </div>
      </article>
      <div class="followup-overview__help">
        <drag-outlined />
        <span>拖动卡片到新阶段；服务端确认成功后看板才会更新。</span>
      </div>
    </section>

    <a-alert
      v-if="loadError"
      class="followup-alert"
      type="error"
      show-icon
      message="新人跟进看板加载失败"
      :description="loadError"
    />
    <a-alert
      v-if="overdueError"
      class="followup-alert"
      type="warning"
      show-icon
      message="超期状态暂时无法确认"
      :description="overdueError"
    />
    <a-alert
      v-if="moveError"
      class="followup-alert"
      type="error"
      show-icon
      closable
      message="跟进阶段未更新"
      :description="moveError"
      @close="moveError = null"
    />

    <section class="followup-panel" aria-labelledby="followup-board-title">
      <header class="followup-panel__heading">
        <div>
          <h1 id="followup-board-title">跟进阶段</h1>
          <p>卡片显示当前阶段停留天数、负责同工与所属分组。</p>
        </div>
        <div class="followup-panel__actions">
          <a-input
            v-model:value="searchText"
            class="followup-search"
            allow-clear
            placeholder="搜索姓名、分组或同工"
          >
            <template #prefix><search-outlined /></template>
          </a-input>
          <span>显示 {{ visibleTotal }} / {{ board.total }} 人</span>
          <a-tooltip title="从服务端重新加载看板与超期状态">
            <a-button :loading="loading" @click="loadFollowups()">
              <template #icon><reload-outlined /></template>
              刷新
            </a-button>
          </a-tooltip>
        </div>
      </header>

      <div v-if="loading && board.total === 0" class="followup-state">
        <span class="followup-state__spinner" aria-hidden="true" />
        <span>正在加载新人跟进看板</span>
      </div>

      <div v-else-if="loadError" class="followup-state">
        <a-empty description="无法读取跟进看板">
          <p class="followup-state__error">{{ loadError }}</p>
          <a-button type="primary" @click="loadFollowups()">重新加载</a-button>
        </a-empty>
      </div>

      <div v-else class="followup-board" aria-label="新人跟进拖拽看板">
        <section
          v-for="lane in visibleStages"
          :key="lane.stage"
          class="followup-lane"
          :class="{ 'followup-lane--drop': dragOverStage === lane.stage }"
          :style="{ '--stage-color': stageMeta(lane.stage).color }"
          @dragover="handleDragOver($event, lane.stage)"
          @dragleave.self="dragOverStage = null"
          @drop="handleDrop($event, lane.stage)"
        >
          <header class="followup-lane__header">
            <div>
              <span class="followup-lane__dot" aria-hidden="true" />
              <h2>{{ stageMeta(lane.stage).label }}</h2>
            </div>
            <strong>{{ lane.count }}</strong>
          </header>
          <p class="followup-lane__description">{{ stageMeta(lane.stage).description }}</p>

          <div class="followup-lane__cards">
            <p v-if="lane.people.length === 0" class="followup-lane__empty">
              {{ searchText.trim() ? '没有匹配的人员' : '暂无人员' }}
            </p>

            <article
              v-for="person in lane.people"
              :key="person.personId"
              class="followup-card"
              :class="{
                'followup-card--dragging': draggingPersonId === person.personId,
                'followup-card--moving': movingPersonId === person.personId,
                'followup-card--overdue': overdueFor(person.personId),
              }"
              :draggable="movingPersonId === null"
              @dragstart="handleDragStart($event, person)"
              @dragend="handleDragEnd"
            >
              <header class="followup-card__header">
                <button type="button" @click="openContact(person.personId)">
                  {{ person.displayName }}
                </button>
                <drag-outlined class="followup-card__drag" aria-label="拖动卡片" />
              </header>

              <div class="followup-card__status">
                <a-tooltip
                  v-if="overdueFor(person.personId)"
                  :title="overdueDescription(overdueFor(person.personId)!)"
                >
                  <a-tag color="red">
                    <clock-circle-outlined />
                    {{ followupDwellLabel(person.dwellDays) }} · 已超期
                  </a-tag>
                </a-tooltip>
                <a-tag v-else color="blue">
                  <clock-circle-outlined />
                  {{ followupDwellLabel(person.dwellDays) }}
                </a-tag>
              </div>

              <dl class="followup-card__meta">
                <div>
                  <dt>负责同工</dt>
                  <dd>{{ followupWorkerLabel(workerNames(person)) }}</dd>
                </div>
                <div>
                  <dt>所属分组</dt>
                  <dd>{{ groupLabel(person) }}</dd>
                </div>
              </dl>

              <div class="followup-card__move" @mousedown.stop @dragstart.stop>
                <span>{{ movingPersonId === person.personId ? '正在保存…' : '移动到' }}</span>
                <a-select
                  :value="person.stage"
                  size="small"
                  :disabled="movingPersonId !== null"
                  aria-label="移动跟进阶段"
                  @change="requestStageMove(person, $event)"
                >
                  <a-select-option
                    v-for="stage in FOLLOWUP_STAGES"
                    :key="stage"
                    :value="stage"
                    :disabled="stage === person.stage"
                  >
                    {{ stageMeta(stage).label }}
                  </a-select-option>
                </a-select>
              </div>
            </article>
          </div>
        </section>
      </div>
    </section>
  </desktop-management-shell>
</template>

<style scoped>
.followup-overview {
  display: grid;
  grid-template-columns: 210px 210px minmax(320px, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.followup-overview article,
.followup-overview__help {
  display: flex;
  min-height: 78px;
  align-items: center;
  gap: 13px;
  padding: 14px 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.followup-overview article > span,
.followup-overview__help > span:first-child {
  color: var(--color-brand);
  font-size: 25px;
}

.followup-overview article div {
  display: grid;
}

.followup-overview article div span {
  color: var(--color-text-secondary);
}

.followup-overview article strong {
  font-size: 26px;
}

.followup-overview__overdue > span {
  color: #c2413a !important;
}

.followup-overview__help {
  color: var(--color-text-secondary);
}

.followup-overview__help > span:last-child {
  line-height: 1.5;
}

.followup-alert {
  margin-bottom: 16px;
}

.followup-panel {
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.followup-panel__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 15px 18px;
  border-bottom: 1px solid var(--color-border);
}

.followup-panel__heading h1,
.followup-panel__heading p {
  margin: 0;
}

.followup-panel__heading h1 {
  font-size: 20px;
}

.followup-panel__heading p {
  margin-top: 2px;
  color: var(--color-text-secondary);
}

.followup-panel__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.followup-panel__actions > span {
  color: var(--color-text-secondary);
  white-space: nowrap;
}

.followup-search {
  width: 280px;
}

.followup-state {
  display: grid;
  min-height: 420px;
  place-content: center;
  justify-items: center;
  gap: 12px;
  color: var(--color-text-secondary);
}

.followup-state__spinner {
  width: 34px;
  height: 34px;
  border: 3px solid #d9e5e0;
  border-top-color: var(--color-brand);
  border-radius: 50%;
  animation: followup-spin 0.8s linear infinite;
}

.followup-state__error {
  max-width: 620px;
  margin: 0 0 14px;
  color: #b42318;
  line-height: 1.5;
  text-align: center;
}

.followup-board {
  display: grid;
  grid-auto-columns: minmax(278px, 1fr);
  grid-auto-flow: column;
  gap: 12px;
  min-height: 540px;
  padding: 14px;
  overflow-x: auto;
  background: var(--color-canvas);
}

.followup-lane {
  width: min(310px, 29vw);
  min-width: 278px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-top: 3px solid var(--stage-color);
  border-radius: 8px;
  background: #f9fbfa;
  transition:
    border-color 0.15s ease,
    background 0.15s ease;
}

.followup-lane--drop {
  border-color: var(--stage-color);
  background: #edf7f2;
  box-shadow: inset 0 0 0 1px var(--stage-color);
}

.followup-lane__header,
.followup-lane__header > div {
  display: flex;
  align-items: center;
}

.followup-lane__header {
  justify-content: space-between;
  gap: 8px;
}

.followup-lane__header > div {
  min-width: 0;
  gap: 8px;
}

.followup-lane__dot {
  width: 9px;
  height: 9px;
  flex: none;
  border-radius: 50%;
  background: var(--stage-color);
}

.followup-lane h2 {
  overflow: hidden;
  margin: 0;
  font-size: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.followup-lane__header strong {
  display: grid;
  min-width: 28px;
  height: 24px;
  padding: 0 7px;
  border-radius: 999px;
  background: #e5ebe8;
  font-size: 13px;
  place-items: center;
}

.followup-lane__description {
  min-height: 36px;
  margin: 5px 0 10px;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.4;
}

.followup-lane__cards {
  display: grid;
  align-content: start;
  gap: 9px;
  min-height: 420px;
}

.followup-lane__empty {
  display: grid;
  min-height: 100px;
  margin: 0;
  border: 1px dashed var(--color-border);
  border-radius: 7px;
  color: var(--color-text-secondary);
  font-size: 13px;
  place-items: center;
}

.followup-card {
  padding: 12px;
  border: 1px solid var(--color-border);
  border-left: 3px solid var(--stage-color);
  border-radius: 7px;
  background: var(--color-surface);
  box-shadow: 0 2px 6px rgb(31 41 55 / 5%);
  cursor: grab;
  transition:
    opacity 0.15s ease,
    box-shadow 0.15s ease;
}

.followup-card:hover {
  box-shadow: 0 5px 14px rgb(31 41 55 / 10%);
}

.followup-card--overdue {
  border-color: #e5a6a3;
  border-left-color: #c2413a;
  background: #fffafa;
}

.followup-card--dragging {
  opacity: 0.45;
}

.followup-card--moving {
  opacity: 0.65;
  cursor: wait;
}

.followup-card__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.followup-card__header button {
  overflow: hidden;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-size: 16px;
  font-weight: 700;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.followup-card__drag {
  flex: none;
  color: #98a2b3;
  font-size: 17px;
}

.followup-card__status {
  margin-top: 9px;
}

.followup-card__meta {
  display: grid;
  gap: 7px;
  margin: 11px 0 0;
}

.followup-card__meta div {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 7px;
  font-size: 13px;
}

.followup-card__meta dt {
  color: var(--color-text-secondary);
}

.followup-card__meta dd {
  overflow: hidden;
  margin: 0;
  color: var(--color-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.followup-card__move {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  margin-top: 11px;
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
  cursor: default;
}

.followup-card__move > span {
  color: var(--color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
}

.followup-card__move :deep(.ant-select) {
  min-width: 0;
}

@keyframes followup-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1200px) {
  .followup-overview {
    grid-template-columns: repeat(2, minmax(180px, 1fr));
  }

  .followup-overview__help {
    grid-column: 1 / -1;
  }

  .followup-panel__heading,
  .followup-panel__actions {
    align-items: flex-start;
    flex-wrap: wrap;
  }
}
</style>
