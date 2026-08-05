import type {
  CreateVisitRequestDto,
  UUID,
  VisitDto,
  VisitFollowUpListItemDto,
} from '@pacams/shared';

import { apiClient } from '@/api/client';

export interface VisitListQuery {
  person?: UUID;
  from?: string;
  to?: string;
}

function buildVisitListPath(query: VisitListQuery): string {
  const params = new URLSearchParams();
  if (query.person) params.set('person', query.person);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  const search = params.toString();
  return search ? `/visits?${search}` : '/visits';
}

export const visitsApi = {
  list(query: VisitListQuery = {}, showError = true): Promise<VisitDto[]> {
    return apiClient.get<VisitDto[]>(buildVisitListPath(query), { showError });
  },
  followUps(): Promise<VisitFollowUpListItemDto[]> {
    return apiClient.get<VisitFollowUpListItemDto[]>('/visits/follow-ups');
  },
  create(input: CreateVisitRequestDto): Promise<VisitDto> {
    return apiClient.post<VisitDto>('/visits', input);
  },
};

export function useVisitsApi() {
  return visitsApi;
}
