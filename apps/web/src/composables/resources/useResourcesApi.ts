import type {
  BrokenResourceLinkReportDto,
  CreateResourceRequestDto,
  ResourceCardDto,
  ResourceLinkDto,
  ResourceListQueryDto,
  UpdateResourceRequestDto,
  UUID,
} from '@pacams/shared';

import { apiClient } from '@/api/client';

export interface ResourceListResponse {
  items: ResourceCardDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface BrokenResourceLinkListItem extends ResourceLinkDto {
  resourceTitle: string;
}

function buildResourceListPath(query: ResourceListQueryDto): string {
  const params = new URLSearchParams();

  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.type) params.set('type', query.type);
  if (query.speaker?.trim()) params.set('speaker', query.speaker.trim());
  if (query.scripture?.trim()) params.set('scripture', query.scripture.trim());
  if (query.tag?.trim()) params.set('tag', query.tag.trim());
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.visibility) params.set('visibility', query.visibility);
  if (query.meeting) params.set('meeting', query.meeting);
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));

  const search = params.toString();
  return search ? `/resources?${search}` : '/resources';
}

export const resourcesApi = {
  list(query: ResourceListQueryDto = {}): Promise<ResourceListResponse> {
    return apiClient.get<ResourceListResponse>(buildResourceListPath(query));
  },
  get(id: UUID): Promise<ResourceCardDto> {
    return apiClient.get<ResourceCardDto>(`/resources/${encodeURIComponent(id)}`);
  },
  create(input: CreateResourceRequestDto): Promise<ResourceCardDto> {
    return apiClient.post<ResourceCardDto>('/resources', input);
  },
  update(id: UUID, input: UpdateResourceRequestDto): Promise<ResourceCardDto> {
    return apiClient.patch<ResourceCardDto>(`/resources/${encodeURIComponent(id)}`, input);
  },
  remove(id: UUID): Promise<void> {
    return apiClient.delete<void>(`/resources/${encodeURIComponent(id)}`);
  },
  reportBroken(linkId: UUID): Promise<BrokenResourceLinkReportDto> {
    return apiClient.post<BrokenResourceLinkReportDto>(
      `/resources/links/${encodeURIComponent(linkId)}/report-broken`,
    );
  },
  listBrokenReports(): Promise<BrokenResourceLinkListItem[]> {
    return apiClient.get<BrokenResourceLinkListItem[]>('/resources/links/broken');
  },
};

export function useResourcesApi() {
  return resourcesApi;
}
