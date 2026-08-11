<script setup lang="ts">
import {
  Button as VanButton,
  CellGroup as VanCellGroup,
  Field as VanField,
  Icon as VanIcon,
  NoticeBar as VanNoticeBar,
  showConfirmDialog,
} from 'vant';
import { computed, onMounted, ref } from 'vue';

import { createMfaQrCodeDataUrl, normalizeMfaCode, useMfaEnrollment } from '@/composables/mfa';
import { notifyError, notifySuccess } from '@/utils/feedback';

const props = withDefaults(defineProps<{ enforced?: boolean }>(), {
  enforced: false,
});
const emit = defineEmits<{
  disabled: [];
  enabled: [];
}>();

const code = ref('');
const disableCode = ref('');
const {
  cancelSetup,
  confirmSetup,
  disableMfa,
  isDisabling,
  isEnabled,
  isStarting,
  isVerifying,
  mustKeepEnabled,
  setup,
  startSetup,
} = useMfaEnrollment();

const qrCodeDataUrl = computed(() => {
  if (!setup.value) return '';
  try {
    return createMfaQrCodeDataUrl(setup.value.otpauthUrl);
  } catch {
    return '';
  }
});

function updateCode(value: string): void {
  code.value = normalizeMfaCode(value);
}

function updateDisableCode(value: string): void {
  disableCode.value = normalizeMfaCode(value);
}

async function beginEnrollment(): Promise<void> {
  code.value = '';
  await startSetup();
}

async function submitEnrollment(): Promise<void> {
  if (await confirmSetup(code.value)) {
    code.value = '';
    emit('enabled');
  }
}

async function confirmDisable(): Promise<void> {
  try {
    await showConfirmDialog({
      title: '解绑双重验证',
      message: '解绑后，登录时将不再要求验证器验证码。',
      confirmButtonText: '确认解绑',
      cancelButtonText: '取消',
      closeOnClickOverlay: false,
    });
  } catch {
    return;
  }

  if (await disableMfa(disableCode.value)) {
    disableCode.value = '';
    emit('disabled');
  }
}

async function copySecret(): Promise<void> {
  const secret = setup.value?.secret;
  if (!secret || !navigator.clipboard?.writeText) {
    notifyError('复制失败，请长按密钥复制');
    return;
  }

  try {
    await navigator.clipboard.writeText(secret);
    notifySuccess('密钥已复制');
  } catch {
    notifyError('复制失败，请长按密钥复制');
  }
}

onMounted(() => {
  if (props.enforced && !isEnabled.value && !setup.value) {
    void beginEnrollment();
  }
});
</script>

<template>
  <section class="mobile-mfa-settings" aria-labelledby="mobile-mfa-settings-title">
    <header class="mobile-mfa-settings__header">
      <div>
        <h2 id="mobile-mfa-settings-title">双重验证</h2>
        <p>使用验证器应用保护当前账号。</p>
      </div>
      <span class="mobile-mfa-settings__status" :class="{ 'is-enabled': isEnabled }">
        <van-icon :name="isEnabled ? 'passed' : 'shield-o'" />
        {{ isEnabled ? '已启用' : '未启用' }}
      </span>
    </header>

    <van-notice-bar v-if="enforced && !isEnabled" wrapable left-icon="warning-o">
      管理员账号必须完成双重验证绑定后才能继续
    </van-notice-bar>

    <div v-if="isEnabled" class="mobile-mfa-settings__enabled">
      <van-icon name="passed" size="28" color="var(--color-brand)" />
      <div>
        <strong>验证器已绑定</strong>
        <p>登录时需要输入验证器生成的 6 位验证码。</p>
      </div>
    </div>

    <template v-if="isEnabled && !mustKeepEnabled && !enforced">
      <van-cell-group inset class="mobile-mfa-settings__fields">
        <van-field
          :model-value="disableCode"
          name="disableCode"
          label="解绑验证码"
          type="tel"
          inputmode="numeric"
          autocomplete="one-time-code"
          placeholder="000000"
          maxlength="6"
          @update:model-value="updateDisableCode"
        />
      </van-cell-group>
      <van-button
        class="mobile-mfa-settings__danger"
        block
        plain
        type="danger"
        :disabled="disableCode.length !== 6"
        :loading="isDisabling"
        @click="confirmDisable"
      >
        验证并解绑
      </van-button>
    </template>

    <van-notice-bar v-else-if="isEnabled && mustKeepEnabled" wrapable left-icon="info-o">
      管理员账号不能解绑双重验证
    </van-notice-bar>

    <template v-if="!isEnabled && setup">
      <section class="mobile-mfa-settings__step" aria-labelledby="mobile-mfa-scan-title">
        <h3 id="mobile-mfa-scan-title">1. 扫描二维码</h3>
        <img v-if="qrCodeDataUrl" :src="qrCodeDataUrl" alt="验证器绑定二维码" />
        <van-notice-bar v-else wrapable color="var(--color-danger)" left-icon="warning-o">
          二维码生成失败，请使用下方密钥手动添加
        </van-notice-bar>
        <div class="mobile-mfa-settings__secret">
          <span>手动输入密钥</span>
          <code>{{ setup.secret }}</code>
          <button type="button" aria-label="复制密钥" title="复制密钥" @click="copySecret">
            <van-icon name="description-o" size="24" />
          </button>
        </div>
      </section>

      <section class="mobile-mfa-settings__step" aria-labelledby="mobile-mfa-confirm-title">
        <h3 id="mobile-mfa-confirm-title">2. 输入验证码确认</h3>
        <van-cell-group inset class="mobile-mfa-settings__fields">
          <van-field
            :model-value="code"
            class="mobile-mfa-settings__code"
            name="code"
            type="tel"
            inputmode="numeric"
            autocomplete="one-time-code"
            autofocus
            placeholder="000000"
            maxlength="6"
            @update:model-value="updateCode"
          />
        </van-cell-group>
        <div class="mobile-mfa-settings__actions">
          <van-button v-if="!enforced" block plain @click="cancelSetup">取消</van-button>
          <van-button
            block
            type="primary"
            :disabled="code.length !== 6"
            :loading="isVerifying"
            @click="submitEnrollment"
          >
            确认启用
          </van-button>
        </div>
      </section>
    </template>

    <div v-else-if="!isEnabled" class="mobile-mfa-settings__start">
      <p>绑定后，每次登录都需要验证器生成的一次性验证码。</p>
      <van-button block type="primary" :loading="isStarting" @click="beginEnrollment">
        {{ enforced ? '重新获取绑定信息' : '启用双重验证' }}
      </van-button>
    </div>
  </section>
</template>

<style scoped>
.mobile-mfa-settings {
  width: 100%;
  padding: 20px 0 24px;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.mobile-mfa-settings__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px 18px;
}

.mobile-mfa-settings h2,
.mobile-mfa-settings h3,
.mobile-mfa-settings p {
  margin: 0;
}

.mobile-mfa-settings h2,
.mobile-mfa-settings h3 {
  font-size: var(--app-font-size);
}

.mobile-mfa-settings__header p,
.mobile-mfa-settings__enabled p,
.mobile-mfa-settings__start p {
  color: var(--color-text-secondary);
  font-size: 15px;
}

.mobile-mfa-settings__status {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.mobile-mfa-settings__status.is-enabled {
  border-color: #8bc9b4;
  background: #eef8f4;
  color: var(--color-brand-active);
}

.mobile-mfa-settings__enabled {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 18px 16px;
  padding: 14px;
  background: #eef8f4;
}

.mobile-mfa-settings__fields :deep(.van-cell-group--inset),
.mobile-mfa-settings__fields {
  margin: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.mobile-mfa-settings__danger {
  width: calc(100% - 32px);
  margin: 16px;
}

.mobile-mfa-settings__step {
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px solid var(--color-border);
}

.mobile-mfa-settings__step h3 {
  padding: 0 16px 14px;
}

.mobile-mfa-settings__step > img {
  display: block;
  width: min(260px, calc(100vw - 72px));
  height: min(260px, calc(100vw - 72px));
  margin: 4px auto 18px;
  image-rendering: pixelated;
}

.mobile-mfa-settings__secret {
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) var(--touch-target-size);
  gap: 5px 8px;
  margin: 0 16px;
  padding: 12px 8px 12px 14px;
  background: var(--color-canvas);
}

.mobile-mfa-settings__secret span {
  grid-column: 1 / -1;
  color: var(--color-text-secondary);
  font-size: 14px;
}

.mobile-mfa-settings__secret code {
  overflow-wrap: anywhere;
  font-size: 16px;
}

.mobile-mfa-settings__secret button {
  display: grid;
  width: var(--touch-target-size);
  height: var(--touch-target-size);
  border: 0;
  background: transparent;
  color: var(--color-brand);
  place-items: center;
}

.mobile-mfa-settings__code :deep(.van-field__control) {
  font-size: 30px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  text-align: center;
}

.mobile-mfa-settings__actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 16px;
}

.mobile-mfa-settings__actions > :only-child {
  grid-column: 1 / -1;
}

.mobile-mfa-settings__start {
  padding: 18px 16px 0;
}

.mobile-mfa-settings__start p {
  margin-bottom: 14px;
}
</style>
