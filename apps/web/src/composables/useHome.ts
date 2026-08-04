import { computed } from 'vue';

import { useAuthStore } from '@/stores/auth';
import { notifyError } from '@/utils/feedback';

export type QuickActionKey = 'contacts' | 'check-in' | 'visits';

export interface QuickAction {
  key: QuickActionKey;
  label: string;
}

const quickActions: readonly QuickAction[] = [
  { key: 'contacts', label: '找人' },
  { key: 'check-in', label: '签到' },
  { key: 'visits', label: '探访' },
];

function getSalutation(hour: number): string {
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function useHome() {
  const authStore = useAuthStore();
  const greeting = computed(() => {
    const displayName = authStore.user?.displayName ?? '平安';
    return `${getSalutation(new Date().getHours())}，${displayName}`;
  });

  function openPlaceholder(label: string): void {
    notifyError(`${label}功能将在后续里程碑开放`);
  }

  return {
    greeting,
    openPlaceholder,
    quickActions,
  };
}
