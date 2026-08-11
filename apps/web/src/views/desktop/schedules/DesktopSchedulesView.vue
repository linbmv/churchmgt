<script setup lang="ts">
import type { ServiceType } from '@pacams/shared';
import {
  CopyOutlined,
  LeftOutlined,
  PlusOutlined,
  ReloadOutlined,
  RightOutlined,
  WarningOutlined,
} from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Empty as AEmpty,
  Modal as AModal,
  Spin as ASpin,
  Tag as ATag,
  Tooltip as ATooltip,
} from 'ant-design-vue';
import { computed, onMounted, ref } from 'vue';

import { useContactsApi } from '@/composables/contacts';
import {
  addDays,
  formatScheduleDate,
  formatWeekRange,
  isDateInRange,
  schedulePersonName,
  scheduleStatusColor,
  scheduleStatusLabel,
  serviceTypeLabel,
  shiftWeek,
  startOfWeek,
  type ScheduleConflictDto,
  type ScheduleListResponseDto,
  type ScheduleSlotDto,
  type ScheduleVacancyDto,
  type ServiceScheduleDto,
  toIsoDate,
  useSchedulesApi,
  weekRange,
} from '@/composables/schedules';
import { notifySuccess } from '@/utils/feedback';
import DesktopManagementShell from '@/views/desktop/contacts/DesktopManagementShell.vue';

import ScheduleEditorModal from './ScheduleEditorModal.vue';

interface GridSlot extends ScheduleSlotDto {
  key: string;
}

interface GridCell {
  ariaLabel: string;
  conflict: boolean;
  key: string;
  schedule: ServiceScheduleDto | undefined;
  slot: GridSlot;
  vacant: boolean;
  vacancyReason: string | null | undefined;
}

interface GridRow {
  cells: GridCell[];
  position: string;
}

interface ScheduleEditorSeed {
  date: string;
  serviceType: ServiceType;
  position: string;
}

interface SchedulePersonOption {
  id: string;
  displayName: string;
}

const SERVICE_TYPE_ORDER: Record<ServiceType, number> = {
  sunday_morning: 0,
  friday_prayer: 1,
  special: 2,
};

function emptyScheduleResponse(): ScheduleListResponseDto {
  return { items: [], positions: [], slots: [], vacancies: [], conflicts: [] };
}

function slotKey(slot: Pick<ScheduleSlotDto, 'date' | 'serviceType'>): string {
  return `${slot.date}::${slot.serviceType}`;
}

function cellKey(slot: Pick<ScheduleSlotDto, 'date' | 'serviceType'>, position: string): string {
  return `${slotKey(slot)}::${position}`;
}

const schedulesApi = useSchedulesApi();
const contactsApi = useContactsApi();
const selectedWeekStart = ref(startOfWeek(new Date()));
const scheduleResponse = ref<ScheduleListResponseDto>(emptyScheduleResponse());
const vacancyResponse = ref<ScheduleVacancyDto[]>([]);
const loading = ref(false);
const loadFailed = ref(false);
const vacancyLoadFailed = ref(false);
const copying = ref(false);
const editorOpen = ref(false);
const editingSchedule = ref<ServiceScheduleDto | null>(null);
const editorSeed = ref<ScheduleEditorSeed | null>(null);
const people = ref<SchedulePersonOption[]>([]);
const peopleLoading = ref(false);
const peopleLoadFailed = ref(false);
const peopleLoaded = ref(false);
let latestRequest = 0;

const selectedRange = computed(() => weekRange(selectedWeekStart.value));
const weekLabel = computed(() => formatWeekRange(selectedWeekStart.value));
const isCurrentWeek = computed(
  () => toIsoDate(selectedWeekStart.value) === toIsoDate(startOfWeek(new Date())),
);

const allVacancies = computed(() => {
  const byKey = new Map<string, ScheduleVacancyDto>();
  for (const vacancy of [...scheduleResponse.value.vacancies, ...vacancyResponse.value]) {
    byKey.set(cellKey(vacancy, vacancy.position), vacancy);
  }
  return [...byKey.values()];
});

const gridSlots = computed<GridSlot[]>(() => {
  const byKey = new Map<string, GridSlot>();
  const addSlot = (slot: ScheduleSlotDto): void => {
    if (!isDateInRange(slot.date, selectedRange.value)) return;
    const key = slotKey(slot);
    const current = byKey.get(key);
    const nextSlot: GridSlot = {
      key,
      date: slot.date,
      serviceType: slot.serviceType,
    };
    const title = slot.title ?? current?.title;
    const startsAt = slot.startsAt !== undefined ? slot.startsAt : current?.startsAt;
    const endsAt = slot.endsAt !== undefined ? slot.endsAt : current?.endsAt;

    if (title !== undefined) nextSlot.title = title;
    if (startsAt !== undefined) nextSlot.startsAt = startsAt;
    if (endsAt !== undefined) nextSlot.endsAt = endsAt;
    byKey.set(key, nextSlot);
  };

  scheduleResponse.value.slots.forEach(addSlot);
  scheduleResponse.value.items.forEach(addSlot);
  allVacancies.value.forEach(addSlot);

  return [...byKey.values()].sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      SERVICE_TYPE_ORDER[left.serviceType] - SERVICE_TYPE_ORDER[right.serviceType],
  );
});

const positions = computed(() => {
  const values = new Set(scheduleResponse.value.positions.map((position) => position.trim()));
  scheduleResponse.value.items.forEach((item) => values.add(item.position.trim()));
  allVacancies.value.forEach((item) => values.add(item.position.trim()));
  values.delete('');
  return [...values].sort((left, right) => left.localeCompare(right, 'zh-CN'));
});

const schedulesByCell = computed(() => {
  const result = new Map<string, ServiceScheduleDto>();
  for (const schedule of scheduleResponse.value.items) {
    result.set(cellKey(schedule, schedule.position), schedule);
  }
  return result;
});

const vacanciesByCell = computed(() => {
  const result = new Map<string, ScheduleVacancyDto>();
  for (const vacancy of allVacancies.value) {
    result.set(cellKey(vacancy, vacancy.position), vacancy);
  }
  return result;
});

const conflictIds = computed(() => {
  const ids = new Set<string>();
  const addConflict = (conflict: ScheduleConflictDto): void => {
    conflict.scheduleIds.forEach((id) => ids.add(id));
  };

  scheduleResponse.value.conflicts.forEach(addConflict);
  for (const schedule of scheduleResponse.value.items) {
    if (schedule.hasConflict || schedule.conflictScheduleIds?.length) {
      ids.add(schedule.id);
      schedule.conflictScheduleIds?.forEach((id) => ids.add(id));
    }
  }

  const byPersonAndSlot = new Map<string, ServiceScheduleDto[]>();
  for (const schedule of scheduleResponse.value.items) {
    if (!schedule.personId) continue;
    const key = `${slotKey(schedule)}::${schedule.personId}`;
    const bucket = byPersonAndSlot.get(key) ?? [];
    bucket.push(schedule);
    byPersonAndSlot.set(key, bucket);
  }
  for (const bucket of byPersonAndSlot.values()) {
    if (bucket.length > 1) bucket.forEach((schedule) => ids.add(schedule.id));
  }

  return ids;
});

const gridRows = computed<GridRow[]>(() =>
  positions.value.map((position) => ({
    position,
    cells: gridSlots.value.map((slot) => {
      const key = cellKey(slot, position);
      const schedule = schedulesByCell.value.get(key);
      const vacancy = vacanciesByCell.value.get(key);
      const personName = schedule ? schedulePersonName(schedule) : null;
      const vacant = Boolean(vacancy) || !schedule?.personId;
      const conflict = Boolean(schedule && conflictIds.value.has(schedule.id));
      const stateLabel = conflict ? '存在冲突' : vacant ? '空缺' : personName;

      return {
        key,
        slot,
        schedule,
        vacant,
        conflict,
        vacancyReason: vacancy?.reason,
        ariaLabel: `${formatScheduleDate(slot.date)} ${serviceTypeLabel(slot.serviceType)} ${position}：${stateLabel ?? '未安排'}`,
      };
    }),
  })),
);

const vacancyCount = computed(
  () => gridRows.value.flatMap((row) => row.cells).filter((cell) => cell.vacant).length,
);
const conflictCount = computed(() => conflictIds.value.size);
const assignedCount = computed(
  () => scheduleResponse.value.items.filter((schedule) => Boolean(schedule.personId)).length,
);
const gridTableStyle = computed(() => ({
  minWidth: `${Math.max(900, 180 + gridSlots.value.length * 190)}px`,
}));

async function loadSchedule(): Promise<void> {
  const request = ++latestRequest;
  loading.value = true;

  const [listResult, vacanciesResult] = await Promise.allSettled([
    schedulesApi.list(selectedRange.value),
    schedulesApi.listVacancies(selectedRange.value),
  ]);

  if (request !== latestRequest) return;

  if (listResult.status === 'fulfilled') {
    scheduleResponse.value = listResult.value;
    loadFailed.value = false;
  } else {
    scheduleResponse.value = emptyScheduleResponse();
    loadFailed.value = true;
  }

  vacancyResponse.value =
    vacanciesResult.status === 'fulfilled'
      ? vacanciesResult.value
      : scheduleResponse.value.vacancies;
  vacancyLoadFailed.value = vacanciesResult.status === 'rejected';
  loading.value = false;
}

async function ensurePeople(force = false): Promise<void> {
  if (peopleLoading.value || (peopleLoaded.value && !force)) return;
  peopleLoading.value = true;
  peopleLoadFailed.value = false;
  try {
    const response = await contactsApi.listAll({}, 500);
    people.value = response.items
      .map((person) => ({ id: person.id, displayName: person.displayName }))
      .sort((left, right) => left.displayName.localeCompare(right.displayName, 'zh-CN'));
    peopleLoaded.value = true;
  } catch {
    peopleLoadFailed.value = true;
  } finally {
    peopleLoading.value = false;
  }
}

function openCreate(): void {
  editingSchedule.value = null;
  editorSeed.value = {
    date: toIsoDate(addDays(selectedWeekStart.value, 6)),
    serviceType: 'sunday_morning',
    position: '',
  };
  editorOpen.value = true;
  void ensurePeople();
}

function openCell(cell: GridCell, position: string): void {
  editingSchedule.value = cell.schedule ?? null;
  editorSeed.value = {
    date: cell.slot.date,
    serviceType: cell.slot.serviceType,
    position,
  };
  editorOpen.value = true;
  void ensurePeople();
}

async function handleChanged(): Promise<void> {
  await loadSchedule();
}

function changeWeek(amount: number): void {
  selectedWeekStart.value = shiftWeek(selectedWeekStart.value, amount);
  void loadSchedule();
}

function goToCurrentWeek(): void {
  selectedWeekStart.value = startOfWeek(new Date());
  void loadSchedule();
}

function copyResultMessage(
  result: Awaited<ReturnType<typeof schedulesApi.copyPreviousWeek>>,
): string {
  const copied = result?.copied ?? result?.created;
  const skipped = result?.skipped;
  if (copied === undefined && skipped === undefined) return '上周排班已复制';

  const parts = [];
  if (copied !== undefined) parts.push(`复制 ${copied} 项`);
  if (skipped !== undefined) parts.push(`跳过 ${skipped} 项`);
  return parts.join('，');
}

function confirmCopyPreviousWeek(): void {
  const targetWeek = toIsoDate(selectedWeekStart.value);
  AModal.confirm({
    title: '复制上周排班？',
    content: `把 ${formatWeekRange(shiftWeek(selectedWeekStart.value, -1))} 的排班复制到 ${weekLabel.value}。已有岗位由服务端按冲突规则处理。`,
    okText: '确认复制',
    cancelText: '取消',
    async onOk() {
      copying.value = true;
      try {
        const result = await schedulesApi.copyPreviousWeek(targetWeek);
        notifySuccess(copyResultMessage(result));
        await loadSchedule();
      } finally {
        copying.value = false;
      }
    },
  });
}

onMounted(() => {
  void loadSchedule();
});
</script>

<template>
  <desktop-management-shell selected="schedules" title="事奉排班">
    <section class="schedule-toolbar" aria-label="排班周次与操作">
      <div class="week-navigation">
        <a-tooltip title="上一周">
          <a-button aria-label="上一周" @click="changeWeek(-1)">
            <template #icon><left-outlined /></template>
          </a-button>
        </a-tooltip>
        <strong>{{ weekLabel }}</strong>
        <a-tooltip title="下一周">
          <a-button aria-label="下一周" @click="changeWeek(1)">
            <template #icon><right-outlined /></template>
          </a-button>
        </a-tooltip>
        <a-button v-if="!isCurrentWeek" @click="goToCurrentWeek">回到本周</a-button>
      </div>

      <div class="schedule-actions">
        <a-tooltip title="刷新排班">
          <a-button aria-label="刷新排班" :loading="loading" @click="loadSchedule">
            <template #icon><reload-outlined /></template>
          </a-button>
        </a-tooltip>
        <a-button :loading="copying" @click="confirmCopyPreviousWeek">
          <template #icon><copy-outlined /></template>
          复制上周
        </a-button>
        <a-button type="primary" @click="openCreate">
          <template #icon><plus-outlined /></template>
          新增排班
        </a-button>
      </div>
    </section>

    <section class="schedule-summary" aria-label="本周排班概览">
      <span
        ><strong>{{ assignedCount }}</strong> 项已安排</span
      >
      <span class="schedule-summary__vacancy"
        ><strong>{{ vacancyCount }}</strong> 个空缺</span
      >
      <span :class="{ 'schedule-summary__conflict': conflictCount > 0 }">
        <strong>{{ conflictCount }}</strong> 项冲突
      </span>
    </section>

    <a-alert
      v-if="conflictCount > 0"
      class="conflict-alert"
      type="error"
      show-icon
      :message="`检测到 ${conflictCount} 项同场次重复服侍，请打开红色单元格调整。`"
    />

    <a-alert
      v-if="!loadFailed && vacancyLoadFailed"
      class="vacancy-alert"
      type="warning"
      show-icon
      message="空缺检测加载失败，当前黄色标记可能不完整。"
    >
      <template #action>
        <a-button size="small" :loading="loading" @click="loadSchedule">重新检测</a-button>
      </template>
    </a-alert>

    <section class="schedule-grid-card" aria-labelledby="schedule-grid-title">
      <header class="schedule-grid-card__header">
        <div>
          <h1 id="schedule-grid-title">周排班网格</h1>
          <p>行是岗位，列是实际场次；黄色为空缺，红色为人员冲突。</p>
        </div>
      </header>

      <a-spin :spinning="loading">
        <div v-if="loadFailed" class="schedule-state">
          <a-empty description="排班加载失败">
            <a-button type="primary" @click="loadSchedule">重新加载</a-button>
          </a-empty>
        </div>

        <div v-else-if="gridSlots.length === 0 || gridRows.length === 0" class="schedule-state">
          <a-empty description="本周尚无排班场次">
            <a-button type="primary" @click="openCreate">新增第一项排班</a-button>
          </a-empty>
        </div>

        <div v-else class="schedule-grid-scroll">
          <table class="schedule-grid" :style="gridTableStyle">
            <thead>
              <tr>
                <th class="schedule-grid__position-heading" scope="col">岗位</th>
                <th v-for="slot in gridSlots" :key="slot.key" scope="col">
                  <span>{{ formatScheduleDate(slot.date) }}</span>
                  <strong>{{ slot.title ?? serviceTypeLabel(slot.serviceType) }}</strong>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in gridRows" :key="row.position">
                <th class="schedule-grid__position" scope="row">{{ row.position }}</th>
                <td v-for="cell in row.cells" :key="cell.key">
                  <button
                    class="schedule-cell"
                    :class="{
                      'schedule-cell--vacant': cell.vacant,
                      'schedule-cell--conflict': cell.conflict,
                    }"
                    type="button"
                    :aria-label="cell.ariaLabel"
                    :title="cell.schedule?.notes ?? cell.vacancyReason ?? undefined"
                    @click="openCell(cell, row.position)"
                  >
                    <template v-if="cell.schedule && schedulePersonName(cell.schedule)">
                      <span class="schedule-cell__person">
                        {{ schedulePersonName(cell.schedule) }}
                      </span>
                      <a-tag :color="scheduleStatusColor(cell.schedule.status)">
                        {{ scheduleStatusLabel(cell.schedule.status) }}
                      </a-tag>
                      <small v-if="cell.schedule.notes">{{ cell.schedule.notes }}</small>
                    </template>
                    <template v-else>
                      <plus-outlined />
                      <span>空缺</span>
                      <small v-if="cell.vacancyReason">{{ cell.vacancyReason }}</small>
                    </template>
                    <span v-if="cell.conflict" class="schedule-cell__conflict">
                      <warning-outlined />
                      同场次冲突
                    </span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </a-spin>
    </section>

    <schedule-editor-modal
      v-model:open="editorOpen"
      :schedule="editingSchedule"
      :seed="editorSeed"
      :people="people"
      :people-loading="peopleLoading"
      :people-load-failed="peopleLoadFailed"
      @retry-people="ensurePeople(true)"
      @saved="handleChanged"
      @removed="handleChanged"
    />
  </desktop-management-shell>
</template>

<style scoped>
.schedule-toolbar,
.week-navigation,
.schedule-actions,
.schedule-summary {
  display: flex;
  align-items: center;
}

.schedule-toolbar {
  justify-content: space-between;
  gap: 16px;
}

.week-navigation,
.schedule-actions {
  gap: 8px;
}

.week-navigation strong {
  min-width: 126px;
  font-size: 18px;
  text-align: center;
}

.schedule-summary {
  gap: 12px;
  margin-top: 14px;
}

.schedule-summary span {
  padding: 7px 11px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text-secondary);
}

.schedule-summary strong {
  margin-right: 3px;
  color: var(--color-text);
}

.schedule-summary__vacancy {
  border-color: #e7c27e !important;
  background: #fff8e8 !important;
}

.schedule-summary__conflict {
  border-color: #e19a9f !important;
  background: #fff1f1 !important;
  color: var(--color-danger) !important;
}

.conflict-alert,
.vacancy-alert {
  margin-top: 14px;
}

.schedule-grid-card {
  margin-top: 14px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.schedule-grid-card__header {
  padding: 16px 18px;
  border-bottom: 1px solid var(--color-border);
}

.schedule-grid-card__header h1,
.schedule-grid-card__header p {
  margin: 0;
}

.schedule-grid-card__header h1 {
  font-size: 17px;
}

.schedule-grid-card__header p {
  margin-top: 3px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.schedule-state {
  display: grid;
  min-height: 360px;
  place-items: center;
}

.schedule-grid-scroll {
  overflow: auto;
  max-height: calc(100vh - 290px);
}

.schedule-grid {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

.schedule-grid th,
.schedule-grid td {
  width: 190px;
  padding: 0;
  border-right: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  vertical-align: top;
}

.schedule-grid tr:last-child th,
.schedule-grid tr:last-child td {
  border-bottom: 0;
}

.schedule-grid th:last-child,
.schedule-grid td:last-child {
  border-right: 0;
}

.schedule-grid thead th {
  position: sticky;
  z-index: 2;
  top: 0;
  height: 76px;
  padding: 12px;
  background: #f7faf8;
  text-align: left;
}

.schedule-grid thead th span,
.schedule-grid thead th strong {
  display: block;
}

.schedule-grid thead th span {
  color: var(--color-text-secondary);
  font-size: 13px;
}

.schedule-grid thead th strong {
  margin-top: 3px;
}

.schedule-grid .schedule-grid__position-heading,
.schedule-grid .schedule-grid__position {
  position: sticky;
  z-index: 3;
  left: 0;
  width: 180px;
  background: #f7faf8;
}

.schedule-grid .schedule-grid__position-heading {
  z-index: 4;
}

.schedule-grid__position {
  padding: 17px 14px !important;
  font-weight: 700;
  text-align: left;
}

.schedule-cell {
  display: flex;
  width: 100%;
  min-height: 126px;
  align-items: flex-start;
  gap: 7px;
  padding: 12px;
  border: 0;
  background: #ffffff;
  color: var(--color-text);
  cursor: pointer;
  flex-direction: column;
  text-align: left;
}

.schedule-cell:hover {
  background: #f2f8f5;
}

.schedule-cell--vacant {
  background: #fff8e8;
  color: #8a5513;
}

.schedule-cell--vacant:hover {
  background: #fff1cf;
}

.schedule-cell--conflict,
.schedule-cell--conflict:hover {
  box-shadow: inset 0 0 0 2px var(--color-danger);
  background: #fff1f1;
}

.schedule-cell__person {
  font-size: 16px;
  font-weight: 700;
}

.schedule-cell small {
  display: -webkit-box;
  overflow: hidden;
  color: var(--color-text-secondary);
  font-size: 13px;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.schedule-cell__conflict {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--color-danger);
  font-size: 13px;
  font-weight: 700;
}

@media (max-width: 1180px) {
  .schedule-toolbar {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
