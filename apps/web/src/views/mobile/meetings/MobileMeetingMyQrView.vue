<script setup lang="ts">
import { Role } from '@pacams/shared';
import {
  Button as VanButton,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
} from 'vant';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  buildQrPreviewCells,
  createPersonalQrValue,
  formatMeetingFullDateTime,
  qrPreviewSize,
} from '@/composables/meetings';
import { useAuthStore } from '@/stores/auth';
import { useMeetingsStore } from '@/stores/meetings';
import { notifyError, notifySuccess } from '@/utils/feedback';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const meetingsStore = useMeetingsStore();
const meetingId = computed(() => String(route.params.id ?? ''));
const meeting = computed(() => meetingsStore.selectedMeeting);
const token = ref('');
const expiresAt = ref('');
const loading = ref(false);
let refreshTimer = 0;

const canIssueMeetingToken = computed(() =>
  authStore.user?.roles.some(
    (role) => role === Role.SuperAdmin || role === Role.Admin || role === Role.GroupLeader,
  ),
);
const valueToShow = computed(() => {
  if (token.value) return token.value;
  const personId = authStore.user?.personId;
  return personId ? createPersonalQrValue(meetingId.value, personId) : '';
});
const previewCells = computed(() => buildQrPreviewCells(valueToShow.value));

function goBack(): void {
  void router.push({ name: 'mobile-meeting-detail', params: { id: meetingId.value } });
}

async function loadMeeting(): Promise<void> {
  if (meeting.value?.id === meetingId.value) return;
  await meetingsStore.loadMeeting(meetingId.value);
}

async function issueToken(): Promise<void> {
  if (!canIssueMeetingToken.value) return;
  loading.value = true;
  try {
    const issued = await meetingsStore.issueQrToken(meetingId.value);
    token.value = issued.token;
    expiresAt.value = issued.expiresAt;
  } catch {
    token.value = '';
    expiresAt.value = '';
    notifyError('无法生成会议二维码，将显示我的二维码');
  } finally {
    loading.value = false;
  }
}

function copyValue(): void {
  const value = valueToShow.value;
  if (!value) return;
  void navigator.clipboard?.writeText(value).then(
    () => notifySuccess('二维码内容已复制'),
    () => notifyError('复制失败，请长按内容复制'),
  );
}

onMounted(async () => {
  try {
    await loadMeeting();
    await issueToken();
  } catch {
    return;
  }
  refreshTimer = window.setInterval(() => {
    void issueToken();
  }, 50_000);
});

onBeforeUnmount(() => {
  if (refreshTimer) window.clearInterval(refreshTimer);
});
</script>

<template>
  <main class="my-qr-page">
    <van-nav-bar title="我的二维码" left-arrow safe-area-inset-top @click-left="goBack" />
    <div v-if="meetingsStore.detailLoading" class="my-qr-page__loading">
      <van-loading color="var(--color-brand)" size="32">正在加载聚会</van-loading>
    </div>
    <template v-else>
      <section class="my-qr-heading">
        <van-icon name="qr" size="32" color="var(--color-brand)" />
        <div>
          <h1>{{ authStore.user?.displayName || '我的签到码' }}</h1>
          <p>{{ meeting?.title || '聚会签到' }}</p>
          <p v-if="meeting">{{ formatMeetingFullDateTime(meeting.scheduledAt) }}</p>
        </div>
      </section>

      <section class="my-qr-card" aria-label="二维码">
        <div v-if="loading" class="my-qr-card__loading">
          <van-loading color="var(--color-brand)" size="34">正在生成</van-loading>
        </div>
        <div v-else class="qr-preview" :style="{ '--qr-size': `${qrPreviewSize}` }">
          <span
            v-for="(cell, index) in previewCells"
            :key="index"
            class="qr-preview__cell"
            :class="{ 'qr-preview__cell--dark': cell }"
          />
        </div>
        <p v-if="token && expiresAt" class="my-qr-card__expiry">
          会议二维码有效至
          {{
            new Date(expiresAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
          }}
        </p>
        <p v-else class="my-qr-card__expiry">请让签到同工使用扫码功能识别此码</p>
      </section>

      <section class="my-qr-value">
        <label for="my-qr-token">二维码内容（识别失败时可复制）</label>
        <textarea id="my-qr-token" :value="valueToShow" readonly rows="4" />
        <van-button class="my-qr-value__copy" block type="primary" @click="copyValue">
          复制二维码内容
        </van-button>
      </section>

      <p class="my-qr-page__hint">
        <template v-if="canIssueMeetingToken">二维码每 60 秒自动更新，避免重复使用。</template>
        <template v-else>请将本页出示给签到同工，由同工的设备完成扫码登记。</template>
      </p>
    </template>
  </main>
</template>

<style scoped>
.my-qr-page {
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: 28px;
  background: var(--color-canvas);
}

.my-qr-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.my-qr-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.my-qr-page__loading {
  display: grid;
  min-height: 65vh;
  place-items: center;
}

.my-qr-heading {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 22px 20px 12px;
  background: var(--color-surface);
}

.my-qr-heading h1,
.my-qr-heading p {
  margin: 0;
}

.my-qr-heading h1 {
  font-size: 24px;
}

.my-qr-heading p {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.my-qr-card {
  display: grid;
  min-height: 360px;
  margin-top: 12px;
  padding: 26px 20px 20px;
  background: var(--color-surface);
  place-items: center;
}

.my-qr-card__loading {
  display: grid;
  min-height: 300px;
  place-items: center;
}

.qr-preview {
  display: grid;
  width: min(78vw, 300px);
  height: min(78vw, 300px);
  grid-template-columns: repeat(29, 1fr);
  grid-template-rows: repeat(29, 1fr);
  padding: 12px;
  border: 10px solid #ffffff;
  outline: 1px solid var(--color-border);
  background: #ffffff;
}

.qr-preview__cell {
  background: #ffffff;
}

.qr-preview__cell--dark {
  background: #111b18;
}

.my-qr-card__expiry {
  margin: 18px 0 0;
  color: var(--color-text-secondary);
  font-size: 15px;
  text-align: center;
}

.my-qr-value {
  margin-top: 12px;
  padding: 20px;
  background: var(--color-surface);
}

.my-qr-value label {
  display: block;
  margin-bottom: 8px;
  color: var(--color-text-secondary);
  font-size: 15px;
}

.my-qr-value textarea {
  display: block;
  width: 100%;
  resize: vertical;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 7px;
  background: var(--color-canvas);
  color: var(--color-text);
  font-size: 13px;
  line-height: 1.45;
}

.my-qr-value__copy {
  min-height: 54px;
  margin-top: 12px;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}

.my-qr-page__hint {
  margin: 16px 20px 0;
  color: var(--color-text-secondary);
  font-size: 15px;
  text-align: center;
}
</style>
