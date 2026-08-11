import type {
  CreateScheduleDto,
  CreateSwapRequestDto,
  ScheduleStatus,
  ServiceType,
  SwapStatus,
  UpdateNotificationPrefsDto,
  UpdateScheduleDto,
} from '@pacams/shared';

export type {
  CreateScheduleDto,
  CreateSwapRequestDto,
  ScheduleStatus,
  ServiceType,
  SwapStatus,
  UpdateNotificationPrefsDto,
  UpdateScheduleDto,
};

export interface SchedulePersonSummary {
  id: string;
  displayName: string;
}

/**
 * The schedule API joins the nullable person relation for the web clients.
 * The database-backed fields remain aligned with the shared schedule DTOs.
 */
export interface ServiceScheduleDto {
  id: string;
  date: string;
  serviceType: ServiceType;
  position: string;
  personId: string | null;
  personName?: string | null;
  person?: SchedulePersonSummary | null;
  assignedBy?: string | null;
  status: ScheduleStatus;
  notes: string | null;
  createdAt?: string;
  updatedAt?: string;
  hasConflict?: boolean;
  conflictScheduleIds?: string[];
}

export interface ScheduleSlotDto {
  date: string;
  serviceType: ServiceType;
  title?: string;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface ScheduleVacancyDto {
  id?: string;
  date: string;
  serviceType: ServiceType;
  position: string;
  reason?: string | null;
}

export interface ScheduleConflictDto {
  scheduleIds: string[];
  date?: string;
  serviceType?: ServiceType;
  personId?: string | null;
  personName?: string | null;
  message?: string;
}

export interface ScheduleListResponseDto {
  items: ServiceScheduleDto[];
  positions: string[];
  slots: ScheduleSlotDto[];
  vacancies: ScheduleVacancyDto[];
  conflicts: ScheduleConflictDto[];
}

export type ScheduleListPayload =
  | ServiceScheduleDto[]
  | {
      items?: ServiceScheduleDto[];
      positions?: string[];
      slots?: ScheduleSlotDto[];
      vacancies?: ScheduleVacancyDto[];
      conflicts?: ScheduleConflictDto[];
    };

export type ScheduleVacancyPayload =
  | ScheduleVacancyDto[]
  | ServiceScheduleDto[]
  | { items?: ScheduleVacancyDto[] | ServiceScheduleDto[] };

export interface CopyPreviousWeekResponseDto {
  copied?: number;
  created?: number;
  skipped?: number;
  conflicts?: ScheduleConflictDto[];
}

export interface MyScheduleResponseDto {
  items: ServiceScheduleDto[];
  conflicts: ScheduleConflictDto[];
}

export interface SwapRequestDto {
  id: string;
  scheduleId: string;
  requesterId: string;
  requesterName?: string | null;
  targetId: string | null;
  targetName?: string | null;
  reason: string | null;
  status: SwapStatus;
  resolvedAt?: string | null;
  createdAt: string;
  canResolve?: boolean;
  schedule?: ServiceScheduleDto | null;
}

export type SwapRequestPayload = SwapRequestDto[] | { items?: SwapRequestDto[] };

export interface ResolveSwapRequestDto {
  status: Extract<SwapStatus, 'approved' | 'rejected'>;
}

export interface NotificationPreferencesDto {
  emailEnabled: boolean;
  scheduleReminderDays: number;
  updatedAt?: string | null;
}

export type NotificationPreferencesUpdateDto = UpdateNotificationPrefsDto;

export interface ScheduleRangeQuery {
  from: string;
  to: string;
}
