import type {
  CreateScheduleDto,
  CreateSwapRequestDto,
  ServiceType,
  SwapStatus,
  UpdateScheduleDto,
} from '@pacams/shared';

import { apiClient, type ApiRequestOptions } from '@/api/client';

import type {
  CopyPreviousWeekResponseDto,
  MyScheduleResponseDto,
  ResolveSwapRequestDto,
  ScheduleConflictDto,
  ScheduleListPayload,
  ScheduleListResponseDto,
  ScheduleRangeQuery,
  ScheduleVacancyDto,
  ScheduleVacancyPayload,
  ServiceScheduleDto,
  SwapRequestDto,
  SwapRequestPayload,
} from './types';

function buildRangeQuery(query: ScheduleRangeQuery): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  return `?${params.toString()}`;
}

function listVacancyItems(
  payload: ScheduleVacancyPayload,
): Array<ScheduleVacancyDto | ServiceScheduleDto> {
  if (Array.isArray(payload)) return payload;
  return payload.items ?? [];
}

function listSwapItems(payload: SwapRequestPayload): SwapRequestDto[] {
  return Array.isArray(payload) ? payload : (payload.items ?? []);
}

function normalizeScheduleList(payload: ScheduleListPayload): ScheduleListResponseDto {
  if (Array.isArray(payload)) {
    return { items: payload, positions: [], slots: [], vacancies: [], conflicts: [] };
  }

  return {
    items: payload.items ?? [],
    positions: payload.positions ?? [],
    slots: payload.slots ?? [],
    vacancies: payload.vacancies ?? [],
    conflicts: payload.conflicts ?? [],
  };
}

function normalizeConflicts(items: ServiceScheduleDto[]): ScheduleConflictDto[] {
  const byPersonSlot = new Map<string, ServiceScheduleDto[]>();
  for (const item of items) {
    if (!item.personId) continue;
    const key = `${item.date}:${item.serviceType}:${item.personId}`;
    const bucket = byPersonSlot.get(key) ?? [];
    bucket.push(item);
    byPersonSlot.set(key, bucket);
  }

  return [...byPersonSlot.values()]
    .filter((bucket) => bucket.length > 1)
    .map((bucket) => {
      const first = bucket[0]!;
      return {
        scheduleIds: bucket.map((item) => item.id),
        date: first.date,
        serviceType: first.serviceType,
        personId: first.personId,
        personName: first.person?.displayName ?? first.personName ?? null,
      };
    });
}

function normalizeMine(
  payload: ScheduleListPayload | MyScheduleResponseDto,
): MyScheduleResponseDto {
  if (Array.isArray(payload)) {
    return { items: payload, conflicts: normalizeConflicts(payload) };
  }

  const items = payload.items ?? [];
  return {
    items,
    conflicts:
      'conflicts' in payload && Array.isArray(payload.conflicts)
        ? payload.conflicts
        : normalizeConflicts(items),
  };
}

export interface ScheduleListQuery extends ScheduleRangeQuery {
  serviceType?: ServiceType;
}

export interface SwapRequestListQuery {
  status?: SwapStatus;
}

interface ScheduleReadOptions {
  showError?: ApiRequestOptions['showError'];
}

function toRequestOptions(options: ScheduleReadOptions): ApiRequestOptions {
  return options.showError === undefined ? {} : { showError: options.showError };
}

export const schedulesApi = {
  list(
    query: ScheduleListQuery,
    options: ScheduleReadOptions = {},
  ): Promise<ScheduleListResponseDto> {
    const params = new URLSearchParams({ from: query.from, to: query.to });
    if (query.serviceType) params.set('serviceType', query.serviceType);
    return apiClient
      .get<ScheduleListPayload>(`/schedules?${params.toString()}`, toRequestOptions(options))
      .then(normalizeScheduleList);
  },

  listMine(
    query: ScheduleRangeQuery,
    options: ScheduleReadOptions = {},
  ): Promise<MyScheduleResponseDto> {
    return apiClient
      .get<ScheduleListPayload | MyScheduleResponseDto>(
        `/schedules/mine${buildRangeQuery(query)}`,
        toRequestOptions(options),
      )
      .then(normalizeMine);
  },

  listVacancies(
    query: ScheduleRangeQuery,
    options: ScheduleReadOptions = {},
  ): Promise<ScheduleVacancyDto[]> {
    return apiClient
      .get<ScheduleVacancyPayload>(
        `/schedules/vacancies${buildRangeQuery(query)}`,
        toRequestOptions(options),
      )
      .then((payload) =>
        listVacancyItems(payload).map((item) => ({
          ...('id' in item && item.id ? { id: item.id } : {}),
          date: item.date,
          serviceType: item.serviceType,
          position: item.position,
          reason: 'reason' in item ? (item.reason ?? null) : null,
        })),
      );
  },

  create(input: CreateScheduleDto): Promise<ServiceScheduleDto> {
    return apiClient.post<ServiceScheduleDto>('/schedules', input);
  },

  update(id: string, input: UpdateScheduleDto): Promise<ServiceScheduleDto> {
    return apiClient.patch<ServiceScheduleDto>(`/schedules/${encodeURIComponent(id)}`, input);
  },

  remove(id: string): Promise<void> {
    return apiClient.delete<void>(`/schedules/${encodeURIComponent(id)}`);
  },

  copyPreviousWeek(weekStart: string): Promise<CopyPreviousWeekResponseDto | undefined> {
    return apiClient.post<CopyPreviousWeekResponseDto | undefined>(
      '/schedules/copy-previous-week',
      {
        weekStart,
      },
    );
  },

  listSwapRequests(
    query: SwapRequestListQuery = {},
    options: ScheduleReadOptions = {},
  ): Promise<SwapRequestDto[]> {
    const params = new URLSearchParams();
    if (query.status) params.set('status', query.status);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return apiClient
      .get<SwapRequestPayload>(`/schedules/swap-requests${suffix}`, toRequestOptions(options))
      .then(listSwapItems);
  },

  createSwapRequest(input: CreateSwapRequestDto): Promise<SwapRequestDto> {
    return apiClient.post<SwapRequestDto>('/schedules/swap-requests', input);
  },

  resolveSwapRequest(id: string, input: ResolveSwapRequestDto): Promise<SwapRequestDto> {
    return apiClient.patch<SwapRequestDto>(
      `/schedules/swap-requests/${encodeURIComponent(id)}`,
      input,
    );
  },
};

export function useSchedulesApi() {
  return schedulesApi;
}
