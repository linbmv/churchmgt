<script setup lang="ts">
import {
  Button as VanButton,
  Empty as VanEmpty,
  Loading as VanLoading,
  Stepper as VanStepper,
  Switch as VanSwitch,
} from 'vant';
import { computed, onMounted, reactive, ref } from 'vue';

import {
  type NotificationPreferencesDto,
  useNotificationPreferencesApi,
} from '@/composables/schedules';
import { notifySuccess } from '@/utils/feedback';

const preferencesApi = useNotificationPreferencesApi();
const preferences = ref<NotificationPreferencesDto | null>(null);
const loading = ref(false);
const saving = ref(false);
const loadFailed = ref(false);
const draft = reactive({
  emailEnabled: false,
  scheduleReminderDays: 0,
});

const dirty = computed(() => {
  if (!preferences.value) return false;
  return (
    draft.emailEnabled !== preferences.value.emailEnabled ||
    draft.scheduleReminderDays !== preferences.value.scheduleReminderDays
  );
});

function setDraft(next: NotificationPreferencesDto): void {
  preferences.value = next;
  draft.emailEnabled = next.emailEnabled;
  draft.scheduleReminderDays = next.scheduleReminderDays;
}

async function load(): Promise<void> {
  loading.value = true;
  loadFailed.value = false;
  try {
    setDraft(await preferencesApi.get());
  } catch {
    preferences.value = null;
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

async function save(): Promise<void> {
  if (!preferences.value || !dirty.value || saving.value) return;

  saving.value = true;
  try {
    const next = await preferencesApi.update({
      emailEnabled: draft.emailEnabled,
      scheduleReminderDays: Math.round(draft.scheduleReminderDays),
    });
    setDraft(next);
    notifySuccess('通知偏好已保存');
  } catch {
    // Keep the draft visible so the user can retry after the real API error.
  } finally {
    saving.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <section class="notification-preferences" aria-labelledby="notification-preferences-title">
    <header class="notification-preferences__header">
      <h1 id="notification-preferences-title">通知偏好</h1>
      <p>排班提醒会按这里的设置发送。</p>
    </header>

    <div v-if="loading" class="notification-preferences__state">
      <van-loading color="var(--color-brand)" size="28">正在加载通知偏好</van-loading>
    </div>

    <div v-else-if="loadFailed" class="notification-preferences__state">
      <van-empty image-size="72" description="通知偏好加载失败">
        <van-button type="primary" plain @click="load">重新加载</van-button>
      </van-empty>
    </div>

    <div v-else-if="preferences" class="notification-preferences__form">
      <div class="notification-preferences__row">
        <div>
          <strong>邮件通知</strong>
          <span>接收排班变更和换班结果</span>
        </div>
        <van-switch v-model="draft.emailEnabled" :disabled="saving" aria-label="邮件通知" />
      </div>

      <div class="notification-preferences__row notification-preferences__row--stepper">
        <div>
          <strong>提前提醒天数</strong>
          <span>在服侍日期前提醒你</span>
        </div>
        <van-stepper
          v-model="draft.scheduleReminderDays"
          min="0"
          max="30"
          integer
          :disabled="saving"
          aria-label="提前提醒天数"
        />
      </div>

      <van-button block type="primary" :loading="saving" :disabled="!dirty" @click="save">
        保存通知偏好
      </van-button>
    </div>
  </section>
</template>

<style scoped>
.notification-preferences {
  padding: 20px 16px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.notification-preferences__header h1,
.notification-preferences__header p {
  margin: 0;
}

.notification-preferences__header h1 {
  font-size: var(--app-font-size);
  line-height: 1.45;
}

.notification-preferences__header p {
  margin-top: 4px;
  color: var(--color-text-secondary);
  font-size: 15px;
}

.notification-preferences__state {
  display: grid;
  min-height: 180px;
  padding-top: 12px;
  place-items: center;
}

.notification-preferences__form {
  display: grid;
  gap: 12px;
  margin-top: 18px;
}

.notification-preferences__row {
  display: flex;
  min-height: 56px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--color-border);
}

.notification-preferences__row > div {
  display: grid;
  min-width: 0;
  gap: 4px;
}

.notification-preferences__row strong {
  line-height: 1.4;
}

.notification-preferences__row span {
  color: var(--color-text-secondary);
  font-size: 14px;
  line-height: 1.4;
}

.notification-preferences__row--stepper :deep(.van-stepper) {
  flex: 0 0 auto;
}
</style>
