import type {
  CreatePrayerItemDto,
  CreatePrayerUpdateDto,
  ISODateTime,
  PrayerVisibility,
  UpdatePrayerItemDto,
  UUID,
} from '@pacams/shared';

import { ApiError, apiClient } from '@/api/client';

export interface PrayerUpdateDto {
  id: UUID;
  prayerId: UUID;
  authorId: UUID | null;
  authorName: string | null;
  content: string;
  createdAt: ISODateTime;
}

export interface PrayerItemDto {
  id: UUID;
  authorId: UUID | null;
  authorName: string | null;
  title: string;
  content: string | null;
  visibility: PrayerVisibility;
  isAnswered: boolean;
  answeredAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  updates: PrayerUpdateDto[];
}

interface PrayerUpdateWireDto extends Omit<PrayerUpdateDto, 'authorId' | 'authorName'> {
  authorId?: UUID | null;
  authorName?: string | null;
}

interface PrayerItemWireDto extends Omit<
  PrayerItemDto,
  'answeredAt' | 'authorId' | 'authorName' | 'content' | 'updates'
> {
  answeredAt?: ISODateTime | null;
  authorId?: UUID | null;
  authorName?: string | null;
  content?: string | null;
  updates?: PrayerUpdateWireDto[];
}

type PrayerListWireDto = PrayerItemWireDto[] | { items: PrayerItemWireDto[] };

/** Keep the server status visible when an M9 endpoint is unavailable. */
export function describePrayerApiError(error: unknown, action: string): string {
  if (error instanceof ApiError) {
    const status = error.status > 0 ? `HTTP ${error.status}` : '网络错误';
    return `${action}失败（${status}）：${error.message}`;
  }
  if (error instanceof Error && error.message.trim()) {
    return `${action}失败：${error.message}`;
  }
  return `${action}失败：未知错误`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeUpdate(update: PrayerUpdateWireDto): PrayerUpdateDto {
  if (
    !isRecord(update) ||
    typeof update.id !== 'string' ||
    typeof update.prayerId !== 'string' ||
    typeof update.content !== 'string' ||
    typeof update.createdAt !== 'string'
  ) {
    throw new Error('祷告进展接口返回的数据不完整');
  }
  return {
    ...update,
    authorId: update.authorId ?? null,
    authorName: update.authorName ?? null,
  };
}

function normalizeItem(item: PrayerItemWireDto): PrayerItemDto {
  if (
    !isRecord(item) ||
    typeof item.id !== 'string' ||
    typeof item.title !== 'string' ||
    (item.content !== null && item.content !== undefined && typeof item.content !== 'string') ||
    (item.visibility !== 'all' && item.visibility !== 'group' && item.visibility !== 'workers') ||
    typeof item.isAnswered !== 'boolean' ||
    typeof item.createdAt !== 'string' ||
    typeof item.updatedAt !== 'string' ||
    (item.updates !== undefined && !Array.isArray(item.updates))
  ) {
    throw new Error('祷告事项接口返回的数据不完整');
  }
  return {
    ...item,
    answeredAt: item.answeredAt ?? null,
    authorId: item.authorId ?? null,
    authorName: item.authorName ?? null,
    content: item.content ?? null,
    updates: (item.updates ?? []).map(normalizeUpdate),
  };
}

function unwrapItems(response: PrayerListWireDto): PrayerItemWireDto[] {
  if (Array.isArray(response)) return response;
  if (isRecord(response) && Array.isArray(response.items)) {
    return response.items as PrayerItemWireDto[];
  }
  throw new Error('祷告事项列表接口返回格式不正确');
}

export const prayerApi = {
  async list(showError = true): Promise<PrayerItemDto[]> {
    const response = await apiClient.get<PrayerListWireDto>('/prayer/items', { showError });
    return unwrapItems(response).map(normalizeItem);
  },

  async create(input: CreatePrayerItemDto): Promise<PrayerItemDto> {
    const response = await apiClient.post<PrayerItemWireDto>('/prayer/items', input);
    return normalizeItem(response);
  },

  async update(id: UUID, input: UpdatePrayerItemDto): Promise<PrayerItemDto> {
    const response = await apiClient.patch<PrayerItemWireDto>(
      `/prayer/items/${encodeURIComponent(id)}`,
      input,
    );
    return normalizeItem(response);
  },

  async markAnswered(id: UUID): Promise<PrayerItemDto | null> {
    const response = await apiClient.post<PrayerItemWireDto | undefined>(
      `/prayer/items/${encodeURIComponent(id)}/mark-answered`,
    );
    return response ? normalizeItem(response) : null;
  },

  remove(id: UUID): Promise<void> {
    return apiClient.delete<void>(`/prayer/items/${encodeURIComponent(id)}`);
  },

  async addUpdate(prayerId: UUID, content: string): Promise<PrayerUpdateDto> {
    const input: CreatePrayerUpdateDto = { prayerId, content };
    const response = await apiClient.post<PrayerUpdateWireDto>(
      `/prayer/items/${encodeURIComponent(prayerId)}/updates`,
      input,
    );
    return normalizeUpdate(response);
  },
};

export function usePrayerApi() {
  return prayerApi;
}
