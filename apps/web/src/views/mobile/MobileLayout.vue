<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue';

import { startVisitQueueReplay } from '@/composables/offline/visitQueue';
import { useSettingsStore } from '@/stores/settings';

const settingsStore = useSettingsStore();
let stopQueueReplay: (() => void) | null = null;

const stopFontSizeSync = watch(
  () => settingsStore.fontSize,
  (fontSize) => {
    document.documentElement.dataset.fontSize = fontSize;
  },
  { immediate: true },
);

onMounted(() => {
  stopQueueReplay = startVisitQueueReplay();
});

onBeforeUnmount(() => {
  stopQueueReplay?.();
  stopFontSizeSync();
  delete document.documentElement.dataset.fontSize;
});
</script>

<template>
  <div class="mobile-view" :data-font-size="settingsStore.fontSize">
    <router-view />
  </div>
</template>

<style>
.offline-sync-toast {
  min-width: min(310px, calc(100vw - 32px));
  padding: 20px 18px;
}

.offline-sync-toast .van-toast__text {
  font-size: var(--app-font-size);
  font-weight: 700;
  line-height: 1.5;
}
</style>
