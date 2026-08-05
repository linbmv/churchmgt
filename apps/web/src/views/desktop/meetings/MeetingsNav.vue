<script setup lang="ts">
import { RadioButton as ARadioButton, RadioGroup as ARadioGroup } from 'ant-design-vue';
import { useRouter } from 'vue-router';

export type MeetingsNavKey = 'overview' | 'series' | 'history';

defineProps<{ active: MeetingsNavKey }>();

const router = useRouter();

const routeNameByKey: Record<MeetingsNavKey, string> = {
  overview: 'desktop-meetings',
  series: 'desktop-meeting-series',
  history: 'desktop-meeting-history',
};

function isNavKey(value: unknown): value is MeetingsNavKey {
  return value === 'overview' || value === 'series' || value === 'history';
}

function handleNavigate(value: unknown): void {
  if (isNavKey(value)) {
    void router.push({ name: routeNameByKey[value] });
  }
}
</script>

<template>
  <nav class="meetings-nav" aria-label="聚会管理导航">
    <a-radio-group
      :value="active"
      button-style="solid"
      size="large"
      @update:value="handleNavigate"
    >
      <a-radio-button value="overview">聚会总览</a-radio-button>
      <a-radio-button value="series">系列管理</a-radio-button>
      <a-radio-button value="history">历史查询</a-radio-button>
    </a-radio-group>
  </nav>
</template>

<style scoped>
.meetings-nav {
  margin-bottom: 14px;
}
</style>
