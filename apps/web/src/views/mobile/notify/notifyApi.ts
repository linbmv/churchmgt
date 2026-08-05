import { ReminderType, type ReminderItemDto, type ReminderListResponseDto } from '@pacams/shared';

import { apiClient } from '@/api/client';

export const reminderTabs = [
  { label: '生日提醒', shortLabel: '生日', value: ReminderType.Birthday },
  { label: '缺席关怀', shortLabel: '缺席', value: ReminderType.Absence },
  { label: '聚会提醒', shortLabel: '聚会', value: ReminderType.Meeting24h },
] as const;

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export const notifyApi = {
  list(showError = true): Promise<ReminderListResponseDto> {
    return apiClient.get<ReminderListResponseDto>('/notify/reminders', { showError });
  },
};

export function reminderTypeLabel(item: ReminderItemDto): string {
  switch (item.type) {
    case ReminderType.Birthday:
      return '生日提醒';
    case ReminderType.Absence:
      return '缺席关怀';
    case ReminderType.Meeting24h:
      return '聚会提醒';
  }
}

export function reminderIcon(item: ReminderItemDto): string {
  switch (item.type) {
    case ReminderType.Birthday:
      return 'gift-o';
    case ReminderType.Absence:
      return 'friends-o';
    case ReminderType.Meeting24h:
      return 'clock-o';
  }
}

export function reminderTitle(item: ReminderItemDto): string {
  switch (item.type) {
    case ReminderType.Birthday:
      return `${item.displayName}的生日`;
    case ReminderType.Absence:
      return `请关怀${item.displayName}`;
    case ReminderType.Meeting24h:
      return item.meetingTitle;
  }
}

export function reminderDescription(item: ReminderItemDto): string {
  switch (item.type) {
    case ReminderType.Birthday:
      return item.daysUntil === 0
        ? '今天生日，记得送上祝福'
        : `${item.daysUntil} 天后生日，记得提前关怀`;
    case ReminderType.Absence:
      return `已连续缺席 ${item.consecutiveAbsences} 次聚会，请尽快联系关怀`;
    case ReminderType.Meeting24h:
      return `${dateTimeFormatter.format(new Date(item.scheduledAt))} · ${item.location || '地点待定'}`;
  }
}
