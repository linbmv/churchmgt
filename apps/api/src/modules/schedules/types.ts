import type {
  CreateScheduleDto,
  CreateSwapRequestDto,
  ISODate,
  Role,
  ScheduleStatus,
  ServiceType,
  SwapStatus,
  UUID,
  UpdateNotificationPrefsDto,
  UpdateScheduleDto,
} from '@pacams/shared';

export interface ScheduleActor {
  userId: UUID;
  personId: UUID;
  roles: readonly Role[];
}

export interface ScheduleRangeQuery {
  from: ISODate;
  to: ISODate;
}

export interface ScheduleListQuery extends ScheduleRangeQuery {
  serviceType?: ServiceType;
}

export interface SwapRequestListQuery {
  status?: SwapStatus;
}

export interface SchedulePersonSummary {
  id: UUID;
  displayName: string;
}

export interface ServiceScheduleResponse {
  id: UUID;
  date: ISODate;
  serviceType: ServiceType;
  position: string;
  personId: UUID | null;
  personName: string | null;
  person: SchedulePersonSummary | null;
  assignedBy: UUID | null;
  status: ScheduleStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleSlotResponse {
  date: ISODate;
  serviceType: ServiceType;
}

export interface ScheduleVacancyResponse {
  id: UUID;
  date: ISODate;
  serviceType: ServiceType;
  position: string;
  reason: string | null;
}

export interface ScheduleConflictResponse {
  scheduleIds: UUID[];
  date: ISODate;
  serviceType: ServiceType;
  personId: UUID | null;
  personName: string | null;
}

export interface ScheduleListResponse {
  items: ServiceScheduleResponse[];
  positions: string[];
  slots: ScheduleSlotResponse[];
  vacancies: ScheduleVacancyResponse[];
  conflicts: ScheduleConflictResponse[];
}

export interface MyScheduleResponse {
  items: ServiceScheduleResponse[];
  conflicts: ScheduleConflictResponse[];
}

export interface CopyPreviousWeekRequest {
  weekStart: ISODate;
}

export interface CopyPreviousWeekResponse {
  copied: number;
  created: number;
  skipped: number;
  conflicts: ScheduleConflictResponse[];
}

export interface SwapRequestResponse {
  id: UUID;
  scheduleId: UUID;
  requesterId: UUID;
  requesterName: string | null;
  targetId: UUID | null;
  targetName: string | null;
  reason: string | null;
  status: SwapStatus;
  resolvedAt: string | null;
  createdAt: string;
  canResolve: boolean;
  schedule: ServiceScheduleResponse | null;
}

export interface ResolveSwapRequest {
  status: Extract<SwapStatus, 'approved' | 'rejected'>;
}

export interface SchedulesService {
  list(actor: ScheduleActor, query: ScheduleListQuery): Promise<ScheduleListResponse>;
  listMine(actor: ScheduleActor, query: ScheduleRangeQuery): Promise<MyScheduleResponse>;
  listVacancies(
    actor: ScheduleActor,
    query: ScheduleRangeQuery,
  ): Promise<ScheduleVacancyResponse[]>;
  create(actor: ScheduleActor, input: CreateScheduleDto): Promise<ServiceScheduleResponse>;
  update(
    actor: ScheduleActor,
    id: UUID,
    input: UpdateScheduleDto,
  ): Promise<ServiceScheduleResponse>;
  remove(actor: ScheduleActor, id: UUID): Promise<void>;
  copyPreviousWeek(actor: ScheduleActor, weekStart: ISODate): Promise<CopyPreviousWeekResponse>;
  listSwapRequests(
    actor: ScheduleActor,
    query: SwapRequestListQuery,
  ): Promise<SwapRequestResponse[]>;
  createSwapRequest(
    actor: ScheduleActor,
    input: CreateSwapRequestDto,
  ): Promise<SwapRequestResponse>;
  resolveSwapRequest(
    actor: ScheduleActor,
    id: UUID,
    input: ResolveSwapRequest,
  ): Promise<SwapRequestResponse>;
}

export interface NotificationPreferencesResponse {
  emailEnabled: boolean;
  scheduleReminderDays: number;
  updatedAt: string | null;
}

export interface NotificationPreferencesService {
  get(actor: ScheduleActor): Promise<NotificationPreferencesResponse>;
  update(
    actor: ScheduleActor,
    input: UpdateNotificationPrefsDto,
  ): Promise<NotificationPreferencesResponse>;
}
