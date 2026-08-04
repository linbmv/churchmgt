<script setup lang="ts">
import type { CommonChildRelationshipSuggestionDto } from '@pacams/shared';
import {
  Button as VanButton,
  Checkbox as VanCheckbox,
  CheckboxGroup as VanCheckboxGroup,
  Popup as VanPopup,
} from 'vant';
import { ref, watch } from 'vue';

const props = defineProps<{
  show: boolean;
  suggestions: CommonChildRelationshipSuggestionDto[];
  spouseName: string;
  linking: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [suggestions: CommonChildRelationshipSuggestionDto[]];
}>();

const selectedChildIds = ref<string[]>([]);

function confirm(): void {
  const selected = new Set(selectedChildIds.value);
  emit(
    'confirm',
    props.suggestions.filter(({ child }) => selected.has(child.id)),
  );
}

watch(
  () => [props.show, props.suggestions] as const,
  ([show, suggestions]) => {
    if (show) selectedChildIds.value = suggestions.map(({ child }) => child.id);
  },
  { deep: true },
);
</script>

<template>
  <van-popup
    :show="show"
    class="children-dialog"
    position="center"
    :close-on-click-overlay="false"
    role="dialog"
    aria-modal="true"
    aria-labelledby="common-children-title"
  >
    <h2 id="common-children-title">确认共同子女</h2>
    <p>系统找到以下可能的共同子女。勾选后，将同时关联到 {{ spouseName }}。</p>

    <van-checkbox-group v-model="selectedChildIds" class="children-dialog__list">
      <van-checkbox
        v-for="suggestion in suggestions"
        :key="suggestion.child.id"
        :name="suggestion.child.id"
        icon-size="25"
      >
        {{ suggestion.child.displayName }}
      </van-checkbox>
    </van-checkbox-group>

    <div class="children-dialog__actions">
      <van-button block plain type="primary" :disabled="linking" @click="emit('cancel')">
        暂不关联
      </van-button>
      <van-button block type="primary" :loading="linking" @click="confirm"> 确认关联 </van-button>
    </div>
  </van-popup>
</template>

<style scoped>
.children-dialog {
  width: min(90vw, 440px);
  max-height: 82vh;
  overflow-y: auto;
  padding: 22px 18px 18px;
  border-radius: 8px;
  background: var(--color-surface);
}

.children-dialog h2 {
  margin: 0;
  color: var(--color-text);
  font-size: 25px;
  line-height: 1.4;
  text-align: center;
}

.children-dialog > p {
  margin: 10px 0 16px;
  color: var(--color-text-secondary);
  font-size: 18px;
  line-height: 1.6;
}

.children-dialog__list {
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}

.children-dialog__list :deep(.van-checkbox) {
  min-height: 58px;
  padding: 10px 14px;
  font-size: 20px;
  font-weight: 700;
}

.children-dialog__list :deep(.van-checkbox + .van-checkbox) {
  border-top: 1px solid var(--color-border);
}

.children-dialog__actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
  margin-top: 18px;
}

.children-dialog__actions :deep(.van-button) {
  min-height: 52px;
  border-radius: 8px;
  font-size: 18px;
  font-weight: 700;
}
</style>
