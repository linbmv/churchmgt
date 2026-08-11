import type { ScheduleStatus, ServiceType, SwapStatus } from '@pacams/shared';

import type { ServiceScheduleDto, SwapRequestDto } from './types';

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  sunday_morning: '主日聚会',
  friday_prayer: '周五祷告会',
  special: '特别聚会',
};

export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  pending: '待确认',
  confirmed: '已确认',
  swapped: '已换班',
};

export const SWAP_STATUS_LABELS: Record<SwapStatus, string> = {
  pending: '待确认',
  approved: '已同意',
  rejected: '已拒绝',
};

export function serviceTypeLabel(value: ServiceType): string {
  return SERVICE_TYPE_LABELS[value];
}

export function schedulePersonName(schedule: ServiceScheduleDto): string | null {
  return schedule.person?.displayName ?? schedule.personName ?? null;
}

export function scheduleStatusLabel(value: ScheduleStatus): string {
  return SCHEDULE_STATUS_LABELS[value];
}

export function scheduleStatusColor(value: ScheduleStatus): string {
  switch (value) {
    case 'confirmed':
      return 'green';
    case 'swapped':
      return 'orange';
    case 'pending':
      return 'blue';
  }
}

export function swapStatusLabel(value: SwapStatus): string {
  return SWAP_STATUS_LABELS[value];
}

export function swapStatusColor(value: SwapStatus): string {
  switch (value) {
    case 'approved':
      return 'green';
    case 'rejected':
      return 'red';
    case 'pending':
      return 'orange';
  }
}

export function swapRequesterLabel(request: SwapRequestDto): string {
  return request.requesterName ?? '一位同工';
}
