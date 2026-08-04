<script setup lang="ts">
import type { SpouseConflictWarningResponseDto } from '@pacams/shared';
import { Button as VanButton, Icon as VanIcon, Popup as VanPopup } from 'vant';
import { computed } from 'vue';

const props = defineProps<{
  show: boolean;
  subjectId: string;
  subjectName: string;
  relatedName: string;
  conflict: SpouseConflictWarningResponseDto | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const affectedPersonName = computed(() =>
  props.conflict?.personId === props.subjectId ? props.subjectName : props.relatedName,
);
const attemptedSpouseName = computed(() =>
  props.conflict?.personId === props.subjectId ? props.relatedName : props.subjectName,
);
</script>

<template>
  <van-popup
    :show="show"
    class="conflict-dialog"
    position="center"
    :close-on-click-overlay="false"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="relationship-conflict-title"
  >
    <div class="conflict-dialog__icon" aria-hidden="true">
      <van-icon name="warning-o" size="38" />
    </div>
    <h2 id="relationship-conflict-title">配偶关系冲突</h2>
    <p class="conflict-dialog__summary">
      {{ affectedPersonName }} 已有配偶关系，不能直接添加新的配偶。
    </p>
    <dl class="conflict-dialog__details">
      <div>
        <dt>已有配偶</dt>
        <dd>{{ conflict?.existingSpouse.displayName }}</dd>
      </div>
      <div>
        <dt>拟新增配偶</dt>
        <dd>{{ attemptedSpouseName }}</dd>
      </div>
    </dl>
    <p class="conflict-dialog__notice">请先核实并解除原配偶关系，再重新添加。</p>
    <van-button block type="danger" @click="emit('close')">我知道了</van-button>
  </van-popup>
</template>

<style scoped>
.conflict-dialog {
  width: min(88vw, 420px);
  padding: 24px 20px 20px;
  border-radius: 8px;
  background: var(--color-surface);
  text-align: center;
}

.conflict-dialog__icon {
  display: grid;
  width: 62px;
  height: 62px;
  margin: 0 auto 10px;
  border-radius: 50%;
  background: #fde8ea;
  color: var(--color-danger);
  place-items: center;
}

.conflict-dialog h2 {
  margin: 0;
  color: var(--color-danger);
  font-size: 26px;
  line-height: 1.4;
}

.conflict-dialog__summary {
  margin: 12px 0 0;
  font-size: 20px;
  font-weight: 700;
  line-height: 1.55;
}

.conflict-dialog__details {
  margin: 16px 0 0;
  border: 1px solid #efc5c9;
  border-radius: 8px;
  text-align: left;
}

.conflict-dialog__details div {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  align-items: center;
  padding: 10px 12px;
}

.conflict-dialog__details div + div {
  border-top: 1px solid #efc5c9;
}

.conflict-dialog__details dt {
  color: var(--color-text-secondary);
  font-size: 16px;
}

.conflict-dialog__details dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 19px;
  font-weight: 700;
}

.conflict-dialog__notice {
  margin: 14px 0 18px;
  color: var(--color-danger);
  font-size: 17px;
  line-height: 1.55;
}

.conflict-dialog :deep(.van-button) {
  min-height: 52px;
  border-radius: 8px;
  font-size: 19px;
  font-weight: 700;
}
</style>
