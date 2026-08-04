<script setup lang="ts">
import { AttendanceMethod, RosterMode, type MeetingRosterRowDto } from '@pacams/shared';
import {
  Empty as VanEmpty,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
  Popup as VanPopup,
} from 'vant';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  sortMeetingRows,
  useDeferredCheckIn,
  type QuickRegistrationCandidate,
  type QuickRegistrationDuplicate,
} from '@/composables/meetings';
import { useMeetingsStore } from '@/stores/meetings';
import { notifyError, notifySuccess } from '@/utils/feedback';

import MeetingRosterVirtualList from './MeetingRosterVirtualList.vue';

type InviteView = 'all' | 'not_arrived' | 'arrived';

const route = useRoute();
const router = useRouter();
const meetingsStore = useMeetingsStore();
const meetingId = computed(() => String(route.params.id ?? ''));
const meeting = computed(() => meetingsStore.selectedMeeting);
const rows = computed(() => meetingsStore.roster?.rows ?? []);
const inviteView = ref<InviteView>('not_arrived');
const namesInput = ref('');
const saving = ref(false);
const lastCreatedNames = ref<string[]>([]);
const duplicateQueue = ref<QuickRegistrationDuplicate[]>([]);
const selectedCandidate = ref<QuickRegistrationCandidate | null>(null);
const activeDuplicate = computed(() => duplicateQueue.value[0] ?? null);
const duplicatePopupOpen = computed({
  get: () => Boolean(activeDuplicate.value),
  set: (open: boolean) => {
    if (!open) skipDuplicate();
  },
});

const { latestPending, pendingIds, schedule, undo, undoSeconds } = useDeferredCheckIn(meetingId);

function isArrived(row: MeetingRosterRowDto): boolean {
  return (
    row.attendanceStatus === 'present' ||
    row.attendanceStatus === 'leave' ||
    pendingIds.value.has(row.personId)
  );
}

const arrivedCount = computed(() => rows.value.filter(isArrived).length);
const notArrivedCount = computed(() => Math.max(0, rows.value.length - arrivedCount.value));
const filteredInvitees = computed(() =>
  sortMeetingRows(
    rows.value.filter((row) => {
      if (inviteView.value === 'arrived') return isArrived(row);
      if (inviteView.value === 'not_arrived') return !isArrived(row);
      return true;
    }),
  ),
);
const parsedNames = computed(() => [
  ...new Set(
    namesInput.value
      .split(/\r?\n/u)
      .map((name) => name.trim())
      .filter(Boolean),
  ),
]);
const groupNames = computed<Record<string, string>>(() =>
  Object.fromEntries(meetingsStore.flatGroups.map((group) => [group.id, group.name])),
);

function goBack(): void {
  void router.push({ name: 'mobile-meeting-detail', params: { id: meetingId.value } });
}

function selectInvitee(row: MeetingRosterRowDto): void {
  if (pendingIds.value.has(row.personId)) {
    undo(row.personId);
    return;
  }
  schedule(row, AttendanceMethod.RollCall);
}

async function saveNames(): Promise<void> {
  const names = parsedNames.value;
  if (names.length === 0) {
    notifyError('请至少输入一个姓名');
    return;
  }

  saving.value = true;
  try {
    const result = await meetingsStore.quickRegister(meetingId.value, names);
    lastCreatedNames.value = result.created.map((item) => item.person.displayName);
    duplicateQueue.value = [...result.duplicates];
    selectedCandidate.value = null;
    namesInput.value = '';

    if (result.created.length > 0) {
      notifySuccess(`已批量登记 ${result.created.length} 人`);
    } else if (result.duplicates.length > 0) {
      notifySuccess('请确认重名候选');
    }
  } catch {
    return;
  } finally {
    saving.value = false;
  }
}

function skipDuplicate(): void {
  duplicateQueue.value.shift();
  selectedCandidate.value = null;
}

async function confirmDuplicate(): Promise<void> {
  const candidate = selectedCandidate.value;
  if (!candidate) {
    notifyError('请选择正确的重名人员');
    return;
  }

  saving.value = true;
  try {
    await meetingsStore.checkIn(meetingId.value, candidate.id, AttendanceMethod.RollCall);
    notifySuccess(`已登记 ${candidate.displayName}`);
    skipDuplicate();
  } catch {
    return;
  } finally {
    saving.value = false;
  }
}

watch(
  meetingId,
  async (id) => {
    if (!id) return;
    try {
      await Promise.all([
        meetingsStore.loadMeeting(id),
        meetingsStore.loadGroups().catch(() => undefined),
      ]);
      await meetingsStore.loadRoster(id);
    } catch {
      return;
    }
  },
  { immediate: true },
);
</script>

<template>
  <main class="gospel-check-in-page">
    <van-nav-bar title="福音聚会签到" left-arrow safe-area-inset-top @click-left="goBack" />

    <div
      v-if="meetingsStore.detailLoading || meetingsStore.rosterLoading"
      class="gospel-check-in-page__loading"
    >
      <van-loading color="var(--color-brand)" size="32">正在加载聚会</van-loading>
    </div>

    <template v-else-if="meeting?.rosterMode === RosterMode.InviteList">
      <section class="invite-summary" aria-label="邀请名单到会统计">
        <p>邀请名单核对</p>
        <h1>{{ meeting.title }}</h1>
        <div class="invite-summary__counts">
          <div>
            <strong>{{ arrivedCount }}</strong>
            <span>已到</span>
          </div>
          <div>
            <strong>{{ notArrivedCount }}</strong>
            <span>未到</span>
          </div>
        </div>
      </section>

      <div class="invite-switch" role="group" aria-label="邀请名单状态">
        <button
          type="button"
          :class="{ 'invite-switch__active': inviteView === 'not_arrived' }"
          @click="inviteView = 'not_arrived'"
        >
          未到 {{ notArrivedCount }}
        </button>
        <button
          type="button"
          :class="{ 'invite-switch__active': inviteView === 'arrived' }"
          @click="inviteView = 'arrived'"
        >
          已到 {{ arrivedCount }}
        </button>
        <button
          type="button"
          :class="{ 'invite-switch__active': inviteView === 'all' }"
          @click="inviteView = 'all'"
        >
          全部 {{ rows.length }}
        </button>
      </div>

      <van-empty
        v-if="filteredInvitees.length === 0"
        class="gospel-check-in-page__empty"
        image-size="88"
        description="当前状态下没有人员"
      />
      <meeting-roster-virtual-list
        v-else
        :rows="filteredInvitees"
        :group-names="groupNames"
        :pending-ids="pendingIds"
        @select="selectInvitee"
      />
    </template>

    <template v-else-if="meeting?.rosterMode === RosterMode.Open">
      <section class="quick-reg-heading">
        <span><van-icon name="friends-o" /> 开放登记</span>
        <h1>{{ meeting.title }}</h1>
        <p>每行输入一个姓名，可一次批量保存。</p>
      </section>

      <section class="quick-reg-form" aria-labelledby="quick-reg-title">
        <header>
          <h2 id="quick-reg-title">极速录入姓名</h2>
          <strong>{{ parsedNames.length }} 人</strong>
        </header>
        <textarea
          v-model="namesInput"
          rows="10"
          maxlength="5000"
          placeholder="张三&#10;李四&#10;王五"
          aria-label="多行姓名"
        />
        <button
          class="quick-reg-form__save"
          type="button"
          :disabled="saving || parsedNames.length === 0"
          @click="saveNames"
        >
          <van-loading v-if="saving" color="#ffffff" size="23" />
          <van-icon v-else name="passed" size="25" />
          <span>批量保存 {{ parsedNames.length || '' }}</span>
        </button>
      </section>

      <section v-if="lastCreatedNames.length > 0" class="quick-reg-result" aria-live="polite">
        <header>
          <van-icon name="checked" size="25" />
          <strong>本次已登记 {{ lastCreatedNames.length }} 人</strong>
        </header>
        <p>{{ lastCreatedNames.join('、') }}</p>
      </section>
    </template>

    <van-empty v-else image-size="96" description="该聚会不是福音签到模式" />

    <aside v-if="latestPending" class="gospel-undo-bar" aria-live="assertive">
      <span
        ><strong>{{ latestPending.displayName }}</strong> 已勾选，{{ undoSeconds }} 秒后保存</span
      >
      <button type="button" @click="undo()">撤销</button>
    </aside>

    <van-popup v-model:show="duplicatePopupOpen" position="bottom" :close-on-click-overlay="false">
      <section v-if="activeDuplicate" class="duplicate-dialog" aria-labelledby="duplicate-title">
        <header>
          <div>
            <p>发现重名</p>
            <h2 id="duplicate-title">重名候选确认</h2>
          </div>
          <button type="button" aria-label="跳过当前重名" @click="skipDuplicate">
            <van-icon name="cross" size="26" />
          </button>
        </header>
        <p class="duplicate-dialog__question">
          “{{ activeDuplicate.name }}”已存在，请选择现场到会的是哪一位：
        </p>
        <div class="duplicate-dialog__candidates" role="radiogroup">
          <button
            v-for="candidate in activeDuplicate.candidates"
            :key="candidate.id"
            type="button"
            role="radio"
            :aria-checked="selectedCandidate?.id === candidate.id"
            :class="{ 'duplicate-candidate--selected': selectedCandidate?.id === candidate.id }"
            @click="selectedCandidate = candidate"
          >
            <span class="duplicate-candidate__avatar">{{ candidate.displayName.charAt(0) }}</span>
            <span>
              <strong>{{ candidate.displayName }}</strong>
              <small>{{
                candidate.personType === 'gospel_friend' ? '福音朋友' : '正式圣徒'
              }}</small>
            </span>
            <van-icon
              :name="selectedCandidate?.id === candidate.id ? 'checked' : 'circle'"
              size="28"
            />
          </button>
        </div>
        <div class="duplicate-dialog__actions">
          <button type="button" @click="skipDuplicate">本次不登记</button>
          <button type="button" :disabled="!selectedCandidate || saving" @click="confirmDuplicate">
            确认已到
          </button>
        </div>
      </section>
    </van-popup>
  </main>
</template>

<style scoped>
.gospel-check-in-page {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  overflow: hidden;
  background: var(--color-canvas);
  flex-direction: column;
}

.gospel-check-in-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.gospel-check-in-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.gospel-check-in-page__loading,
.gospel-check-in-page__empty {
  display: grid;
  min-height: 0;
  flex: 1;
  place-items: center;
}

.invite-summary {
  padding: 16px 20px 18px;
  background: #125441;
  color: #ffffff;
}

.invite-summary p,
.invite-summary h1 {
  margin: 0;
}

.invite-summary > p {
  color: rgb(255 255 255 / 72%);
  font-size: 15px;
}

.invite-summary h1 {
  overflow: hidden;
  font-size: 23px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.invite-summary__counts {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-top: 15px;
}

.invite-summary__counts div {
  display: flex;
  min-height: 92px;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
  border: 1px solid rgb(255 255 255 / 24%);
  border-radius: 8px;
  background: rgb(255 255 255 / 10%);
}

.invite-summary__counts strong {
  align-self: center;
  font-size: 46px;
  line-height: 1;
}

.invite-summary__counts span {
  align-self: center;
  font-size: 17px;
}

.invite-switch {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--color-border);
  background: #edf0ef;
}

.invite-switch button {
  min-height: 48px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 15px;
  font-weight: 700;
}

.invite-switch .invite-switch__active {
  background: #ffffff;
  box-shadow: 0 2px 7px rgb(31 41 55 / 12%);
  color: var(--color-brand-active);
}

.quick-reg-heading {
  padding: 22px 20px;
  background: #125441;
  color: #ffffff;
}

.quick-reg-heading span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: rgb(255 255 255 / 76%);
  font-size: 15px;
}

.quick-reg-heading h1,
.quick-reg-heading p {
  margin: 0;
}

.quick-reg-heading h1 {
  margin-top: 4px;
  font-size: 25px;
}

.quick-reg-heading p {
  color: rgb(255 255 255 / 76%);
  font-size: 16px;
}

.quick-reg-form,
.quick-reg-result {
  margin-top: 12px;
  padding: 18px 20px 20px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.quick-reg-form header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.quick-reg-form h2 {
  margin: 0;
  font-size: 21px;
}

.quick-reg-form header strong {
  color: var(--color-brand-active);
}

.quick-reg-form textarea {
  display: block;
  width: 100%;
  min-height: 230px;
  margin-top: 12px;
  resize: vertical;
  padding: 14px;
  border: 2px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-canvas);
  color: var(--color-text);
  font-size: 20px;
  line-height: 1.8;
}

.quick-reg-form textarea:focus {
  border-color: var(--color-brand);
}

.quick-reg-form__save {
  display: flex;
  width: 100%;
  min-height: 58px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 14px;
  border: 0;
  border-radius: 8px;
  background: var(--color-brand);
  color: #ffffff;
  font-size: 19px;
  font-weight: 700;
}

.quick-reg-form__save:disabled {
  background: #9ca9a4;
}

.quick-reg-result header {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--color-brand-active);
}

.quick-reg-result p {
  margin: 8px 0 0;
  color: var(--color-text-secondary);
}

.gospel-undo-bar {
  position: fixed;
  z-index: 20;
  right: 12px;
  bottom: max(12px, env(safe-area-inset-bottom));
  left: 12px;
  display: flex;
  min-height: 62px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px 10px 16px;
  border-radius: 9px;
  background: #28332f;
  box-shadow: 0 8px 24px rgb(0 0 0 / 22%);
  color: #ffffff;
  font-size: 15px;
}

.gospel-undo-bar span,
.gospel-undo-bar strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gospel-undo-bar button {
  min-width: 68px;
  min-height: 44px;
  border: 1px solid rgb(255 255 255 / 55%);
  border-radius: 7px;
  background: transparent;
  color: #ffffff;
  font-weight: 700;
}

.duplicate-dialog {
  max-height: 85vh;
  overflow-y: auto;
  padding: 18px 18px max(20px, env(safe-area-inset-bottom));
  background: var(--color-surface);
}

.duplicate-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.duplicate-dialog header p,
.duplicate-dialog header h2 {
  margin: 0;
}

.duplicate-dialog header p {
  color: var(--color-danger);
  font-size: 14px;
  font-weight: 700;
}

.duplicate-dialog header h2 {
  font-size: 22px;
}

.duplicate-dialog header > button {
  display: grid;
  width: 48px;
  height: 48px;
  border: 0;
  background: transparent;
  place-items: center;
}

.duplicate-dialog__question {
  margin: 14px 0;
  color: var(--color-text-secondary);
}

.duplicate-dialog__candidates {
  display: grid;
  gap: 9px;
}

.duplicate-dialog__candidates > button {
  display: flex;
  width: 100%;
  min-height: 72px;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border: 2px solid var(--color-border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--color-text);
  text-align: left;
}

.duplicate-dialog__candidates > button.duplicate-candidate--selected {
  border-color: var(--color-brand);
  background: #edf8f4;
}

.duplicate-candidate__avatar {
  display: grid;
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 50%;
  background: #e0f2ea;
  color: var(--color-brand-active);
  font-weight: 700;
  place-items: center;
}

.duplicate-dialog__candidates > button > span:nth-child(2) {
  min-width: 0;
  flex: 1;
}

.duplicate-dialog__candidates strong,
.duplicate-dialog__candidates small {
  display: block;
}

.duplicate-dialog__candidates small {
  color: var(--color-text-secondary);
}

.duplicate-dialog__actions {
  display: grid;
  grid-template-columns: 1fr 1.2fr;
  gap: 10px;
  margin-top: 16px;
}

.duplicate-dialog__actions button {
  min-height: 54px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: #ffffff;
  color: var(--color-text);
  font-weight: 700;
}

.duplicate-dialog__actions button:last-child {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: #ffffff;
}

.duplicate-dialog__actions button:disabled {
  border-color: #9ca9a4;
  background: #9ca9a4;
}
</style>
