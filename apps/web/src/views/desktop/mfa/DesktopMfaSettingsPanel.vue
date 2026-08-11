<script setup lang="ts">
import {
  CheckCircleOutlined,
  CopyOutlined,
  QrcodeOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons-vue';
import {
  Alert as AAlert,
  Button as AButton,
  Form as AForm,
  FormItem as AFormItem,
  Input as AInput,
  Tag as ATag,
} from 'ant-design-vue';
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

async function submitDisable(): Promise<void> {
  if (await disableMfa(disableCode.value)) {
    disableCode.value = '';
    emit('disabled');
  }
}

async function copySecret(): Promise<void> {
  const secret = setup.value?.secret;
  if (!secret || !navigator.clipboard?.writeText) {
    notifyError('复制失败，请手动选择密钥');
    return;
  }

  try {
    await navigator.clipboard.writeText(secret);
    notifySuccess('密钥已复制');
  } catch {
    notifyError('复制失败，请手动选择密钥');
  }
}

onMounted(() => {
  if (props.enforced && !isEnabled.value && !setup.value) {
    void beginEnrollment();
  }
});
</script>

<template>
  <section class="mfa-settings" aria-labelledby="desktop-mfa-settings-title">
    <header class="mfa-settings__header">
      <div class="mfa-settings__title">
        <safety-certificate-outlined />
        <div>
          <h2 id="desktop-mfa-settings-title">双重验证</h2>
          <p>使用验证器应用保护当前账号。</p>
        </div>
      </div>
      <a-tag :color="isEnabled ? 'success' : 'default'">
        {{ isEnabled ? '已启用' : '未启用' }}
      </a-tag>
    </header>

    <a-alert
      v-if="enforced && !isEnabled"
      type="warning"
      show-icon
      message="管理员账号必须完成双重验证绑定后才能继续"
    />

    <div v-if="isEnabled" class="mfa-settings__enabled">
      <check-circle-outlined />
      <div>
        <strong>验证器已绑定</strong>
        <p>登录时需要输入验证器生成的 6 位验证码。</p>
      </div>
    </div>

    <template v-if="isEnabled && !mustKeepEnabled && !enforced">
      <a-form class="mfa-settings__disable" layout="vertical" @finish="submitDisable">
        <a-form-item label="解绑验证码">
          <a-input
            :value="disableCode"
            class="mfa-code-input"
            inputmode="numeric"
            autocomplete="one-time-code"
            placeholder="000000"
            :maxlength="6"
            @update:value="updateDisableCode"
          />
        </a-form-item>
        <a-button danger html-type="submit" :loading="isDisabling">验证并解绑</a-button>
      </a-form>
    </template>

    <a-alert
      v-else-if="isEnabled && mustKeepEnabled"
      type="info"
      show-icon
      message="管理员账号不能解绑双重验证"
    />

    <template v-if="!isEnabled && setup">
      <div class="mfa-settings__steps">
        <section class="mfa-settings__qr" aria-labelledby="desktop-mfa-scan-title">
          <div class="mfa-settings__section-title">
            <qrcode-outlined />
            <h3 id="desktop-mfa-scan-title">1. 扫描二维码</h3>
          </div>
          <img v-if="qrCodeDataUrl" :src="qrCodeDataUrl" alt="验证器绑定二维码" />
          <a-alert v-else type="error" show-icon message="二维码生成失败，请使用下方密钥手动添加" />
          <div class="mfa-settings__secret">
            <span>手动输入密钥</span>
            <code>{{ setup.secret }}</code>
            <a-button type="text" aria-label="复制密钥" title="复制密钥" @click="copySecret">
              <template #icon><copy-outlined /></template>
            </a-button>
          </div>
        </section>

        <section class="mfa-settings__confirm" aria-labelledby="desktop-mfa-confirm-title">
          <h3 id="desktop-mfa-confirm-title">2. 输入验证码确认</h3>
          <a-form layout="vertical" @finish="submitEnrollment">
            <a-form-item label="6 位验证码">
              <a-input
                :value="code"
                class="mfa-code-input"
                inputmode="numeric"
                autocomplete="one-time-code"
                autofocus
                placeholder="000000"
                :maxlength="6"
                @update:value="updateCode"
              />
            </a-form-item>
            <div class="mfa-settings__actions">
              <a-button v-if="!enforced" @click="cancelSetup">取消</a-button>
              <a-button
                type="primary"
                html-type="submit"
                :disabled="code.length !== 6"
                :loading="isVerifying"
              >
                确认启用
              </a-button>
            </div>
          </a-form>
        </section>
      </div>
    </template>

    <div v-else-if="!isEnabled" class="mfa-settings__start">
      <p>绑定后，每次登录都需要验证器生成的一次性验证码。</p>
      <a-button type="primary" :loading="isStarting" @click="beginEnrollment">
        {{ enforced ? '重新获取绑定信息' : '启用双重验证' }}
      </a-button>
    </div>
  </section>
</template>

<style scoped>
.mfa-settings {
  width: 100%;
  padding: 24px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
}

.mfa-settings__header,
.mfa-settings__title,
.mfa-settings__section-title,
.mfa-settings__enabled,
.mfa-settings__secret,
.mfa-settings__actions {
  display: flex;
  align-items: center;
}

.mfa-settings__header {
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 20px;
}

.mfa-settings__title {
  gap: 12px;
}

.mfa-settings__title > span {
  color: var(--color-brand);
  font-size: 28px;
}

.mfa-settings h2,
.mfa-settings h3,
.mfa-settings p {
  margin: 0;
}

.mfa-settings h2 {
  font-size: 20px;
}

.mfa-settings__title p,
.mfa-settings__enabled p,
.mfa-settings__start p {
  color: var(--color-text-secondary);
}

.mfa-settings__enabled {
  gap: 12px;
  margin: 20px 0;
  padding: 16px;
  background: #eef8f4;
}

.mfa-settings__enabled > span {
  color: var(--color-brand);
  font-size: 26px;
}

.mfa-settings__disable {
  max-width: 320px;
  margin-top: 20px;
}

.mfa-settings__steps {
  display: grid;
  grid-template-columns: minmax(300px, 1fr) minmax(280px, 0.8fr);
  gap: 28px;
  margin-top: 22px;
}

.mfa-settings__qr,
.mfa-settings__confirm {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.mfa-settings__section-title {
  gap: 8px;
}

.mfa-settings__qr > img {
  display: block;
  width: 232px;
  height: 232px;
  margin: 18px auto;
  image-rendering: pixelated;
}

.mfa-settings__secret {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 10px;
  padding: 12px;
  background: var(--color-canvas);
}

.mfa-settings__secret span {
  grid-column: 1 / -1;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.mfa-settings__secret code {
  overflow-wrap: anywhere;
  font-size: 15px;
}

.mfa-settings__confirm h3 {
  margin-bottom: 20px;
}

.mfa-code-input :deep(input) {
  font-size: 28px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  text-align: center;
}

.mfa-settings__actions {
  justify-content: flex-end;
  gap: 10px;
}

.mfa-settings__start {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-top: 18px;
}
</style>
