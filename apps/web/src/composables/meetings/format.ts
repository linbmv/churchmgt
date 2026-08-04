import type { MeetingStatus, MeetingType, RosterMode } from '@pacams/shared';

export const meetingTypeLabels: Record<MeetingType, string> = {
  sunday: '主日聚会',
  prayer: '祷告会',
  small_group: '小组聚会',
  gospel: '福音聚会',
  special: '特别聚会',
};

export const meetingStatusLabels: Record<MeetingStatus, string> = {
  planned: '待开始',
  ongoing: '进行中',
  done: '已结束',
  cancelled: '已取消',
};

export const rosterModeLabels: Record<RosterMode, string> = {
  all: '全体人员',
  groups: '指定小组',
  invite_list: '邀请名单',
  open: '开放登记',
};

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatMeetingDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}

export function formatMeetingFullDateTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
}
