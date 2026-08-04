<script setup lang="ts">
import { AttendanceMethod } from '@pacams/shared';
import {
  Button as VanButton,
  Field as VanField,
  Icon as VanIcon,
  Loading as VanLoading,
  NavBar as VanNavBar,
} from 'vant';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { parsePersonalQrValue } from '@/composables/meetings';
import { useMeetingsStore } from '@/stores/meetings';
import { notifyError, notifySuccess } from '@/utils/feedback';

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

const route = useRoute();
const router = useRouter();
const meetingsStore = useMeetingsStore();
const meetingId = computed(() => String(route.params.id ?? ''));
const video = ref<HTMLVideoElement | null>(null);
const manualToken = ref('');
const cameraMessage = ref('正在请求摄像头权限…');
const cameraActive = ref(false);
const submitting = ref(false);
let stream: MediaStream | null = null;
let detector: BarcodeDetectorLike | null = null;
let animationFrame = 0;
let detecting = false;

function goBack(): void {
  void router.push({ name: 'mobile-meeting-detail', params: { id: meetingId.value } });
}

function stopCamera(): void {
  if (animationFrame) window.cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  cameraActive.value = false;
}

async function redeem(value: string): Promise<void> {
  const normalized = value.trim();
  if (!normalized || submitting.value) return;
  submitting.value = true;
  stopCamera();

  try {
    const personalPayload = parsePersonalQrValue(normalized);
    let actualMeetingId = meetingId.value;
    if (personalPayload) {
      actualMeetingId = personalPayload.meetingId;
      await meetingsStore.checkIn(actualMeetingId, personalPayload.personId, AttendanceMethod.Qr);
    } else {
      const response = await meetingsStore.redeemQrToken(normalized);
      actualMeetingId = response.attendance.meetingId;
    }
    notifySuccess('签到成功');
    await router.replace({ name: 'mobile-meeting-detail', params: { id: actualMeetingId } });
  } catch {
    cameraMessage.value = '二维码无效或已使用，请重新扫描';
    notifyError('二维码无效或已使用，请重新扫描');
  } finally {
    submitting.value = false;
  }
}

async function detectFrame(): Promise<void> {
  if (!detector || !video.value || !cameraActive.value) return;
  if (!detecting) {
    detecting = true;
    try {
      const results = await detector.detect(video.value);
      const value = results.find((result) => result.rawValue?.trim())?.rawValue;
      if (value) {
        await redeem(value);
        return;
      }
    } catch {
      cameraMessage.value = '暂时无法识别，请将二维码放入取景框';
    } finally {
      detecting = false;
    }
  }
  if (cameraActive.value) animationFrame = window.requestAnimationFrame(() => void detectFrame());
}

async function startCamera(): Promise<void> {
  const barcodeDetector = (
    globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructorLike }
  ).BarcodeDetector;
  if (barcodeDetector) {
    detector = new barcodeDetector({ formats: ['qr_code'] });
  } else {
    cameraMessage.value = '当前浏览器不支持自动识别，请粘贴二维码内容';
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    cameraMessage.value = '当前浏览器无法调起摄像头，请粘贴二维码内容';
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
    if (!video.value) return;
    video.value.srcObject = stream;
    await video.value.play();
    cameraActive.value = true;
    cameraMessage.value = detector ? '请将二维码放入框内' : '相机已开启，请使用下方内容输入';
    if (detector) animationFrame = window.requestAnimationFrame(() => void detectFrame());
  } catch {
    cameraMessage.value = '摄像头权限未开启，请在浏览器设置中允许访问';
  }
}

function submitManual(): void {
  void redeem(manualToken.value);
}

onMounted(() => {
  void startCamera();
});

onBeforeUnmount(() => {
  stopCamera();
});
</script>

<template>
  <main class="qr-scan-page">
    <van-nav-bar title="扫码签到" left-arrow safe-area-inset-top @click-left="goBack" />
    <section class="qr-scan-camera" aria-label="二维码取景器">
      <div class="qr-scan-camera__frame">
        <video ref="video" autoplay muted playsinline aria-label="摄像头取景画面" />
        <span class="qr-scan-camera__corner qr-scan-camera__corner--top-left" />
        <span class="qr-scan-camera__corner qr-scan-camera__corner--top-right" />
        <span class="qr-scan-camera__corner qr-scan-camera__corner--bottom-left" />
        <span class="qr-scan-camera__corner qr-scan-camera__corner--bottom-right" />
        <div v-if="!cameraActive" class="qr-scan-camera__placeholder">
          <van-loading v-if="!submitting" color="#ffffff" size="30" />
          <van-icon v-else name="passed" color="#ffffff" size="38" />
        </div>
      </div>
      <p class="qr-scan-camera__message">{{ cameraMessage }}</p>
    </section>

    <section class="qr-scan-manual" aria-labelledby="manual-token-title">
      <h1 id="manual-token-title">也可以粘贴二维码内容</h1>
      <van-field
        v-model="manualToken"
        type="textarea"
        rows="2"
        autosize
        clearable
        placeholder="粘贴 qr-token 或成员二维码内容"
        aria-label="二维码内容"
      />
      <van-button
        class="qr-scan-manual__submit"
        type="primary"
        block
        :loading="submitting"
        :disabled="!manualToken.trim()"
        @click="submitManual"
      >
        确认签到
      </van-button>
      <button
        class="qr-scan-manual__my-qr"
        type="button"
        @click="router.push({ name: 'mobile-meeting-my-qr', params: { id: meetingId } })"
      >
        出示我的二维码
      </button>
    </section>
  </main>
</template>

<style scoped>
.qr-scan-page {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-canvas);
}

.qr-scan-page :deep(.van-nav-bar__content) {
  min-height: 52px;
}

.qr-scan-page :deep(.van-nav-bar__title) {
  font-size: var(--app-font-size);
}

.qr-scan-camera {
  padding: 26px 20px 20px;
  background: #18231f;
  color: #ffffff;
  text-align: center;
}

.qr-scan-camera__frame {
  position: relative;
  width: min(100%, 340px);
  aspect-ratio: 1;
  margin: 0 auto;
  overflow: hidden;
  border-radius: 12px;
  background: #0c1210;
}

.qr-scan-camera__frame video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.qr-scan-camera__placeholder {
  position: absolute;
  display: grid;
  background: rgb(0 0 0 / 55%);
  inset: 0;
  place-items: center;
}

.qr-scan-camera__corner {
  position: absolute;
  width: 42px;
  height: 42px;
  border-color: #ffffff;
  border-style: solid;
}

.qr-scan-camera__corner--top-left {
  top: 20%;
  left: 20%;
  border-width: 4px 0 0 4px;
}

.qr-scan-camera__corner--top-right {
  top: 20%;
  right: 20%;
  border-width: 4px 4px 0 0;
}

.qr-scan-camera__corner--bottom-left {
  bottom: 20%;
  left: 20%;
  border-width: 0 0 4px 4px;
}

.qr-scan-camera__corner--bottom-right {
  right: 20%;
  bottom: 20%;
  border-width: 0 4px 4px 0;
}

.qr-scan-camera__message {
  margin: 14px 0 0;
  color: rgb(255 255 255 / 82%);
  font-size: 16px;
}

.qr-scan-manual {
  margin-top: 12px;
  padding: 20px;
  background: var(--color-surface);
}

.qr-scan-manual h1 {
  margin: 0 0 12px;
  font-size: 20px;
}

.qr-scan-manual :deep(.van-field) {
  min-height: 76px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.qr-scan-manual__submit {
  min-height: 56px;
  margin-top: 14px;
  border-color: var(--color-brand);
  background: var(--color-brand);
  font-weight: 700;
}

.qr-scan-manual__my-qr {
  display: block;
  min-height: 48px;
  margin: 10px auto 0;
  border: 0;
  background: transparent;
  color: var(--color-brand-active);
  font-weight: 700;
}
</style>
