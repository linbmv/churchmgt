import type { ServiceType, SwapStatus, ScheduleStatus } from '../constants/schedule-constants';

export interface CreateScheduleDto {
  date: string;
  serviceType: ServiceType;
  position: string;
  personId?: string;
  notes?: string;
}

export interface UpdateScheduleDto {
  personId?: string | null;
  status?: ScheduleStatus;
  notes?: string;
}

export interface CreateSwapRequestDto {
  scheduleId: string;
  targetId?: string;
  reason?: string;
}
