import type { FollowupStage } from '@pacams/shared';

export interface FollowupStageMeta {
  label: string;
  description: string;
  color: string;
}

export const FOLLOWUP_STAGE_META: Record<FollowupStage, FollowupStageMeta> = {
  new_contact: {
    label: '初次来访',
    description: '7 天内完成首次联系',
    color: '#2563eb',
  },
  contacted: {
    label: '慕道 / 已联系',
    description: '14 天内安排下一步关怀',
    color: '#7c3aed',
  },
  attending: {
    label: '得救 / 稳定聚会',
    description: '30 天内确认持续参与',
    color: '#0891b2',
  },
  baptized: {
    label: '已受浸',
    description: '陪伴进入教会生活',
    color: '#059669',
  },
  member: {
    label: '正式成员',
    description: '已完成新人跟进',
    color: '#15803d',
  },
  inactive: {
    label: '暂停跟进',
    description: '暂时不在主动管道中',
    color: '#64748b',
  },
};

export function followupDwellLabel(days: number): string {
  return `停留 ${Math.max(0, Math.floor(days))} 天`;
}

export function followupWorkerLabel(names: readonly string[]): string {
  return names.length > 0 ? names.join('、') : '待分配同工';
}
