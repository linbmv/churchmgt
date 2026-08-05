import type {
  CreateMeetingRequestDto,
  MeetingDto,
  MeetingListItemDto,
  MeetingRosterResponseDto,
  MeetingType,
  UUID,
} from '@pacams/shared';

import { apiClient } from '@/api/client';
import { meetingsApi } from '@/composables/meetings';

export type SeriesRecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly';

export interface SeriesRecurrenceInput {
  freq: SeriesRecurrenceFrequency;
  day: number;
  time: string;
}

export interface MeetingSeriesRecord {
  id: UUID;
  name: string;
  meetingType: MeetingType;
  recurrence: SeriesRecurrenceInput;
  location: string | null;
  targetGroupIds: UUID[];
  active: boolean;
}

export interface CreateSeriesInput {
  name: string;
  meetingType: MeetingType;
  recurrence: SeriesRecurrenceInput;
  location?: string | null;
  targetGroupIds?: UUID[];
  active?: boolean;
}

export interface UpdateSeriesInput {
  name?: string;
  meetingType?: MeetingType;
  recurrence?: SeriesRecurrenceInput;
  location?: string | null;
  targetGroupIds?: UUID[];
  active?: boolean;
  syncFutureMeetings?: boolean;
}

export interface SeriesMutationResult {
  series: MeetingSeriesRecord;
  meetings: MeetingDto[];
}

function unwrapItems<T>(response: T[] | { items: T[] }): T[] {
  return Array.isArray(response) ? response : response.items;
}

export async function listSeries(): Promise<MeetingSeriesRecord[]> {
  const response = await apiClient.get<MeetingSeriesRecord[] | { items: MeetingSeriesRecord[] }>(
    '/meeting-series',
  );
  return unwrapItems(response);
}

export function createSeries(input: CreateSeriesInput): Promise<SeriesMutationResult> {
  return apiClient.post<SeriesMutationResult>('/meeting-series', input);
}

export function updateSeries(
  seriesId: UUID,
  input: UpdateSeriesInput,
): Promise<SeriesMutationResult> {
  return apiClient.patch<SeriesMutationResult>(
    `/meeting-series/${encodeURIComponent(seriesId)}`,
    input,
  );
}

export function createMeeting(input: CreateMeetingRequestDto): Promise<MeetingDto> {
  return apiClient.post<MeetingDto>('/meetings', input);
}

export function fetchRosterQuiet(meetingId: UUID): Promise<MeetingRosterResponseDto> {
  return apiClient.get<MeetingRosterResponseDto>(
    `/meetings/${encodeURIComponent(meetingId)}/roster`,
    { showError: false },
  );
}

export interface MeetingRangeQuery {
  from: string;
  to: string;
  type?: MeetingType;
}

export async function fetchMeetingsInRange(query: MeetingRangeQuery): Promise<MeetingListItemDto[]> {
  const items: MeetingListItemDto[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const response = await meetingsApi.list({
      from: query.from,
      to: query.to,
      page,
      pageSize: 100,
      ...(query.type ? { type: query.type } : {}),
    });
    items.push(...response.items);
    totalPages = response.pagination.totalPages;
    page += 1;
  } while (page <= totalPages && page <= 5);

  return items;
}
