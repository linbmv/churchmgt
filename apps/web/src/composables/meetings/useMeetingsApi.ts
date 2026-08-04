import type {
  AttendanceMethod,
  CheckInResponseDto,
  GroupTreeNodeDto,
  MeetingDto,
  MeetingListItemDto,
  MeetingListQueryDto,
  MeetingRosterResponseDto,
  PersonType,
  UUID,
} from '@pacams/shared';

import { ApiError, apiClient } from '@/api/client';

export interface MeetingListRequest extends MeetingListQueryDto {
  page?: number;
  pageSize?: number;
}

export interface MeetingListResponse {
  items: MeetingListItemDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface IssuedMeetingQrToken {
  token: string;
  expiresAt: string;
}

interface IssuedMeetingQrTokenResponse {
  token: string;
  expires_at?: string;
  expiresAt?: string;
}

export interface QuickRegistrationCandidate {
  id: UUID;
  displayName: string;
  personType: PersonType;
}

export interface QuickRegistrationDuplicate {
  name: string;
  candidates: QuickRegistrationCandidate[];
}

export interface QuickRegistrationCreated {
  person: {
    id: UUID;
    displayName: string;
    personType: PersonType;
    pinyinFull: string;
    pinyinInitials: string;
    groupId: UUID;
  };
  attendance: CheckInResponseDto['attendance'];
}

export interface QuickRegistrationResponse {
  created: QuickRegistrationCreated[];
  duplicates: QuickRegistrationDuplicate[];
}

function buildMeetingQuery(query: MeetingListRequest): string {
  const params = new URLSearchParams();

  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.type) params.set('type', query.type);
  if (query.group) params.set('group', query.group);
  if (query.speaker?.trim()) params.set('speaker', query.speaker.trim());
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));

  const search = params.toString();
  return search ? `/meetings?${search}` : '/meetings';
}

function isRetryable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

async function retryNetworkRequest<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === 1) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }
  }

  throw lastError;
}

export function createIdempotencyKey(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const versionByte = bytes[6];
  const variantByte = bytes[8];
  if (versionByte !== undefined) bytes[6] = (versionByte & 0x0f) | 0x40;
  if (variantByte !== undefined) bytes[8] = (variantByte & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function issueQrToken(meetingId: UUID): Promise<IssuedMeetingQrToken> {
  const response = await apiClient.post<IssuedMeetingQrTokenResponse>(
    `/meetings/${encodeURIComponent(meetingId)}/qr-token`,
  );
  const expiresAt = response.expires_at ?? response.expiresAt;

  if (!expiresAt) {
    throw new Error('QR token response is missing its expiry');
  }

  return { token: response.token, expiresAt };
}

export const meetingsApi = {
  list(query: MeetingListRequest = {}): Promise<MeetingListResponse> {
    return apiClient.get<MeetingListResponse>(buildMeetingQuery(query));
  },
  get(id: UUID): Promise<MeetingDto> {
    return apiClient.get<MeetingDto>(`/meetings/${encodeURIComponent(id)}`);
  },
  getRoster(id: UUID): Promise<MeetingRosterResponseDto> {
    return apiClient.get<MeetingRosterResponseDto>(`/meetings/${encodeURIComponent(id)}/roster`);
  },
  listGroups(): Promise<GroupTreeNodeDto[]> {
    return apiClient
      .get<GroupTreeNodeDto[] | { items: GroupTreeNodeDto[] }>('/groups')
      .then((response) => (Array.isArray(response) ? response : response.items));
  },
  checkIn(
    meetingId: UUID,
    personId: UUID,
    method: AttendanceMethod,
    idempotencyKey = createIdempotencyKey(),
  ): Promise<CheckInResponseDto> {
    const body = {
      person_id: personId,
      method,
      idempotency_key: idempotencyKey,
    };

    return retryNetworkRequest(() =>
      apiClient.post<CheckInResponseDto>(
        `/meetings/${encodeURIComponent(meetingId)}/checkin`,
        body,
      ),
    );
  },
  issueQrToken,
  redeemQrToken(token: string): Promise<CheckInResponseDto> {
    const requestId = createIdempotencyKey();
    return apiClient.post<CheckInResponseDto>(
      '/meetings/checkin/qr',
      { token: token.trim() },
      { headers: { 'Idempotency-Key': requestId } },
    );
  },
  quickRegister(meetingId: UUID, names: string[]): Promise<QuickRegistrationResponse> {
    const requestId = createIdempotencyKey();
    return retryNetworkRequest(() =>
      apiClient.post<QuickRegistrationResponse>(
        `/meetings/${encodeURIComponent(meetingId)}/quick-reg`,
        { names },
        { headers: { 'Idempotency-Key': requestId } },
      ),
    );
  },
};

export function useMeetingsApi() {
  return meetingsApi;
}
