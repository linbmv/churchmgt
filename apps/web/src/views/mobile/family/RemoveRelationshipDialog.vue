<script setup lang="ts">
import type { FamilyRelationshipDto } from '@pacams/shared';
import { RelationshipType } from '@pacams/shared';
import { Button as VanButton, Icon as VanIcon, Popup as VanPopup } from 'vant';
import { computed } from 'vue';

const props = defineProps<{
  show: boolean;
  subjectName: string;
  relationship: FamilyRelationshipDto | null;
  removing: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();

const reverseRelationshipList = computed(() => {
  const relationship = props.relationship;
  if (!relationship) return [];

  const relatedName = relationship.relatedPerson.displayName;
  if (relationship.type === RelationshipType.Parent) {
    return [
      `${props.subjectName} 的子女：${relatedName}`,
      `${relatedName} 的父母：${props.subjectName}`,
    ];
  }
  if (relationship.type === RelationshipType.Child) {
    return [
      `${props.subjectName} 的父母：${relatedName}`,
      `${relatedName} 的子女：${props.subjectName}`,
    ];
  }
  if (relationship.type === RelationshipType.Sibling) {
    return [
      `${props.subjectName} 的兄弟姊妹：${relatedName}`,
      `${relatedName} 的兄弟姊妹：${props.subjectName}`,
    ];
  }
  return [
    `${props.subjectName} 的配偶：${relatedName}`,
    `${relatedName} 的配偶：${props.subjectName}`,
  ];
});
</script>

<template>
  <van-popup
    :show="show"
    class="remove-dialog"
    position="center"
    :close-on-click-overlay="false"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="remove-relationship-title"
  >
    <div class="remove-dialog__icon" aria-hidden="true">
      <van-icon name="delete-o" size="36" />
    </div>
    <h2 id="remove-relationship-title">确认解除关系</h2>
    <p class="remove-dialog__lead">以下两条关联将同步解除：</p>
    <ul class="remove-dialog__list">
      <li v-for="item in reverseRelationshipList" :key="item">{{ item }}</li>
    </ul>
    <p class="remove-dialog__warning">解除后不会删除联系人，但此操作无法自动撤销。</p>
    <div class="remove-dialog__actions">
      <van-button block plain type="primary" :disabled="removing" @click="emit('cancel')">
        取消
      </van-button>
      <van-button block type="danger" :loading="removing" @click="emit('confirm')">
        确认解除
      </van-button>
    </div>
  </van-popup>
</template>

<style scoped>
.remove-dialog {
  width: min(90vw, 440px);
  padding: 22px 18px 18px;
  border-radius: 8px;
  background: var(--color-surface);
}

.remove-dialog__icon {
  display: grid;
  width: 60px;
  height: 60px;
  margin: 0 auto 10px;
  border-radius: 50%;
  background: #fde8ea;
  color: var(--color-danger);
  place-items: center;
}

.remove-dialog h2 {
  margin: 0;
  color: var(--color-danger);
  font-size: 26px;
  line-height: 1.4;
  text-align: center;
}

.remove-dialog__lead {
  margin: 14px 0 10px;
  font-size: 19px;
  font-weight: 700;
}

.remove-dialog__list {
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid #efc5c9;
  border-radius: 8px;
  list-style: none;
}

.remove-dialog__list li {
  padding: 12px 14px;
  overflow-wrap: anywhere;
  font-size: 19px;
  font-weight: 700;
  line-height: 1.5;
}

.remove-dialog__list li + li {
  border-top: 1px solid #efc5c9;
}

.remove-dialog__warning {
  margin: 14px 0 18px;
  color: var(--color-danger);
  font-size: 17px;
  line-height: 1.55;
}

.remove-dialog__actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}

.remove-dialog__actions :deep(.van-button) {
  min-height: 52px;
  border-radius: 8px;
  font-size: 18px;
  font-weight: 700;
}
</style>
