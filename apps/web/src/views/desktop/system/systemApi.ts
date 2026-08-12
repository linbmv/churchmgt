import type {
  AuditListResponseDto,
  AuditQueryDto,
  RestoreTrashItemResponseDto,
  TrashItemDto,
} from '@pacams/shared';

import { apiClient, ApiError } from '@/api/client';
import { pinia } from '@/stores';
import { useAuthStore } from '@/stores/auth';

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

export interface BackupArchive {
  kind: 'daily' | 'monthly';
  modifiedAt: string;
  name: string;
  sizeBytes: number;
}

export interface BackupStatus {
  archiveDirAvailable: boolean;
  archives: BackupArchive[];
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function parseAttachmentName(header: string | null): string {
  return header?.match(/filename="?([^";]+)"?/i)?.[1] ?? 'pacams-backup.sql.gz';
}

export const backupApi = {
  status(): Promise<BackupStatus> {
    return apiClient.get<BackupStatus>('/backup/status');
  },

  /** Streams a fresh pg_dump from the server and saves it via the browser. */
  async download(): Promise<void> {
    const authStore = useAuthStore(pinia);
    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}/backup/download`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/gzip',
          ...(authStore.accessToken ? { Authorization: `Bearer ${authStore.accessToken}` } : {}),
        },
      });
    } catch (error) {
      throw new ApiError('网络连接失败，请稍后重试', 0, error);
    }

    if (!response.ok) {
      let message = '备份下载失败，请稍后重试';
      try {
        const payload = (await response.json()) as { message?: string };
        if (payload.message) message = payload.message;
      } catch {
        // Non-JSON error body; keep the fallback message.
      }
      throw new ApiError(message, response.status, message);
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = parseAttachmentName(response.headers.get('content-disposition'));
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  },
};
