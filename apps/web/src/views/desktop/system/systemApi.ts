import type {
  AuditListResponseDto,
  AuditQueryDto,
  RestoreTrashItemResponseDto,
  TrashItemDto,
} from '@pacams/shared';

import { apiClient } from '@/api/client';

export interface TrashListItem extends TrashItemDto {
  deletedBy?: string | null;
  deletedByName?: string | null;
}

type SupportedAuditQuery = Omit<AuditQueryDto, 'action'>;

function buildAuditPath(query: SupportedAuditQuery): string {
  const params = new URLSearchParams();
  if (query.entity) params.set('entity', query.entity);
  if (query.actor) params.set('actor', query.actor);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
  const search = params.toString();
  return search ? `/audit?${search}` : '/audit';
}

export const trashApi = {
  list(): Promise<TrashListItem[]> {
    return apiClient.get<TrashListItem[]>('/trash');
  },
  restore(entity: string, id: string): Promise<RestoreTrashItemResponseDto> {
    return apiClient.post<RestoreTrashItemResponseDto>(
      `/trash/${encodeURIComponent(entity)}/${encodeURIComponent(id)}/restore`,
    );
  },
};

export const auditApi = {
  list(query: SupportedAuditQuery = {}): Promise<AuditListResponseDto> {
    return apiClient.get<AuditListResponseDto>(buildAuditPath(query));
  },
};
