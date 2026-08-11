import type { PrayerVisibility } from '@pacams/shared';

export interface PrayerVisibilityOption {
  value: PrayerVisibility;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
}

export const PRAYER_VISIBILITY_OPTIONS = [
  {
    value: 'all',
    label: '全体可见',
    shortLabel: '全体',
    description: '所有已登录成员都可以看到',
    color: 'green',
  },
  {
    value: 'group',
    label: '本组可见',
    shortLabel: '小组',
    description: '仅与发布者同组的成员可以看到',
    color: 'blue',
  },
  {
    value: 'workers',
    label: '同工可见',
    shortLabel: '同工',
    description: '敏感事项，仅同工与管理员可以看到',
    color: 'orange',
  },
] as const satisfies readonly PrayerVisibilityOption[];

const prayerDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function prayerVisibilityOption(visibility: PrayerVisibility): PrayerVisibilityOption {
  return (
    PRAYER_VISIBILITY_OPTIONS.find((option) => option.value === visibility) ??
    PRAYER_VISIBILITY_OPTIONS[2]
  );
}

export function formatPrayerDateTime(value: string | null): string {
  if (!value) return '时间未知';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : prayerDateTimeFormatter.format(date);
}
