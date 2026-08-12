<script setup lang="ts">
import { RadioButton as ARadioButton, RadioGroup as ARadioGroup } from 'ant-design-vue';
import { computed } from 'vue';
import { useRouter } from 'vue-router';

import { useAuthStore } from '@/stores/auth';

export type SystemNavKey = 'trash' | 'audit' | 'backup';

defineProps<{ active: SystemNavKey }>();

const router = useRouter();
const authStore = useAuthStore();
const isSuperAdmin = computed(() => authStore.user?.roles.includes('super_admin') ?? false);

function handleNavigate(value: unknown): void {
  if (value === 'trash') {
    void router.push({ name: 'desktop-system-trash' });
  } else if (value === 'audit' && isSuperAdmin.value) {
    void router.push({ name: 'desktop-system-audit' });
  } else if (value === 'backup' && isSuperAdmin.value) {
    void router.push({ name: 'desktop-system-backup' });
  }
}
</script>

<template>
  <nav class="system-nav" aria-label="系统管理导航">
    <a-radio-group :value="active" button-style="solid" size="large" @update:value="handleNavigate">
      <a-radio-button value="trash">回收站</a-radio-button>
      <a-radio-button v-if="isSuperAdmin" value="audit">审计查询</a-radio-button>
      <a-radio-button v-if="isSuperAdmin" value="backup">数据备份</a-radio-button>
    </a-radio-group>
  </nav>
</template>

<style scoped>
.system-nav {
  margin-bottom: 14px;
}
</style>
