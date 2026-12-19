import type {
  ContactDetailResponseDto,
  ContactExportRequestDto,
  ContactImportConfirmRequestDto,
  ContactImportPreviewRowDto,
  ContactListQueryDto,
  ContactListResponseDto,
  CreateContactRequestDto,
  GroupMemberOperationResponseDto,
  GroupTreeNodeDto,
  SetGroupLeaderRequestDto,
  UpdateContactRequestDto,
  UUID,
} from '@pacams/shared';

import { apiClient, ApiError, type ApiRequestOptions } from '@/api/client';
import { pinia } from '@/stores';
import { useAuthStore } from '@/stores/auth';

export type ContactSortField = 'displayName' | 'personType' | 'primaryPhone';
export type ContactSortOrder = 'asc' | 'desc';

export interface ContactTableQuery extends ContactListQueryDto {
  sortBy?: ContactSortField;
  sortOrder?: ContactSortOrder;
}

export interface GroupMemberDto {
  personId: UUID;
  displayName: string;
  memberRole: 'leader' | 'member';
  validFrom: string;
  validTo: string | null;
}

export interface GroupMutationInput {
  name: string;
  kind: GroupTreeNodeDto['kind'];
  parentId: UUID | null;
}

export interface ContactImportPreviewResponse {
  rows: ContactImportPreviewRowDto[];
}

export interface ContactImportResult {
  imported: number;
  skipped: number;
  failed: number;
  errors: Array<{ rowNumber: number; message: string }>;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function buildUrl(path: string): string {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function appendOptional(params: URLSearchParams, key: string, value: unknown): void {
  if (value !== undefined && value !== null && value !== '') {
    params.set(key, String(value));
  }
}

function unwrapItems<T>(response: T[] | { items: T[] }): T[] {
  return Array.isArray(response) ? response : response.items;
}

export function listContacts(
  query: ContactTableQuery,
  options: Pick<ApiRequestOptions, 'showError'> = {},
): Promise<ContactListResponseDto> {
  const params = new URLSearchParams();
  appendOptional(params, 'q', query.q?.trim());
  appendOptional(params, 'group', query.group);
  appendOptional(params, 'type', query.type);
  appendOptional(params, 'page', query.page);
  appendOptional(params, 'pageSize', query.pageSize);
  appendOptional(params, 'sortBy', query.sortBy);
  appendOptional(params, 'sortOrder', query.sortOrder);
  return apiClient.get<ContactListResponseDto>(`/contacts?${params.toString()}`, options);
}

export function getContact(contactId: UUID): Promise<ContactDetailResponseDto> {
  return apiClient.get<ContactDetailResponseDto>(`/contacts/${contactId}`);
}

export function createContact(input: CreateContactRequestDto): Promise<ContactDetailResponseDto> {
  return apiClient.post<ContactDetailResponseDto>('/contacts', input);
}

export function updateContact(
  contactId: UUID,
  input: UpdateContactRequestDto,
): Promise<ContactDetailResponseDto> {
  return apiClient.patch<ContactDetailResponseDto>(`/contacts/${contactId}`, input);
}

export function archiveContact(contactId: UUID): Promise<void> {
  return apiClient.delete<void>(`/contacts/${contactId}`);
}

export async function getGroupTree(
  options: Pick<ApiRequestOptions, 'showError'> = {},
): Promise<GroupTreeNodeDto[]> {
  const response = await apiClient.get<GroupTreeNodeDto[] | { items: GroupTreeNodeDto[] }>(
    '/groups',
    options,
  );
  return unwrapItems(response);
}

export async function getGroupMembers(groupId: UUID): Promise<GroupMemberDto[]> {
  const response = await apiClient.get<GroupMemberDto[] | { items: GroupMemberDto[] }>(
    `/groups/${groupId}/members`,
  );
  return unwrapItems(response);
}

export function createGroup(input: GroupMutationInput): Promise<GroupTreeNodeDto> {
  return apiClient.post<GroupTreeNodeDto>('/groups', input);
}

export function updateGroup(
  groupId: UUID,
  input: Partial<GroupMutationInput>,
): Promise<GroupTreeNodeDto> {
  return apiClient.patch<GroupTreeNodeDto>(`/groups/${groupId}`, input);
}

export function archiveGroup(groupId: UUID): Promise<void> {
  return apiClient.delete<void>(`/groups/${groupId}`);
}

export function addGroupMember(
  groupId: UUID,
  personId: UUID,
): Promise<GroupMemberOperationResponseDto> {
  return apiClient.post<GroupMemberOperationResponseDto>(`/groups/${groupId}/members`, {
    personId,
  });
}

export function removeGroupMember(
  groupId: UUID,
  personId: UUID,
): Promise<GroupMemberOperationResponseDto> {
  return apiClient.delete<GroupMemberOperationResponseDto>(`/groups/${groupId}/members`, {
    body: { personId },
  });
}

export function setGroupLeader(
  groupId: UUID,
  input: SetGroupLeaderRequestDto,
): Promise<GroupMemberOperationResponseDto> {
  return apiClient.put<GroupMemberOperationResponseDto>(`/groups/${groupId}/leader`, input);
}

export async function previewContactImport(
  file: File,
  duplicateDetectionRule: ContactImportConfirmRequestDto['duplicateDetectionRule'],
): Promise<ContactImportPreviewResponse> {
  const body = new FormData();
  body.append('file', file);
  const response = await apiClient.post<
    ContactImportPreviewRowDto[] | ContactImportPreviewResponse
  >(`/contacts/import?duplicateDetectionRule=${encodeURIComponent(duplicateDetectionRule)}`, body);
  return { rows: Array.isArray(response) ? response : response.rows };
}

export async function confirmContactImport(
  input: ContactImportConfirmRequestDto,
): Promise<ContactImportResult> {
  const response = await apiClient.post<
    Partial<ContactImportResult> & {
      createdCount?: number;
      importedCount?: number;
      skippedCount?: number;
      failedCount?: number;
    }
  >('/contacts/import', input);

  return {
    imported: response.imported ?? response.importedCount ?? response.createdCount ?? 0,
    skipped: response.skipped ?? response.skippedCount ?? 0,
    failed: response.failed ?? response.failedCount ?? 0,
    errors: response.errors ?? [],
  };
}

function parseDownloadName(header: string | null): string {
  if (!header) return '联系人.xlsx';
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return '联系人.xlsx';
    }
  }
  return header.match(/filename="?([^";]+)"?/i)?.[1] ?? '联系人.xlsx';
}

export async function exportContacts(input: ContactExportRequestDto): Promise<void> {
  const params = new URLSearchParams();
  appendOptional(params, 'q', input.q?.trim());
  appendOptional(params, 'group', input.group);
  appendOptional(params, 'type', input.type);
  if (input.contactIds?.length) {
    params.set('contactIds', input.contactIds.join(','));
  }

  const authStore = useAuthStore(pinia);
  let response: Response;
  try {
    response = await fetch(buildUrl(`/contacts/export?${params.toString()}`), {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ...(authStore.accessToken ? { Authorization: `Bearer ${authStore.accessToken}` } : {}),
      },
    });
  } catch (error) {
    throw new ApiError('网络连接失败，请稍后重试', 0, error);
  }

  if (!response.ok) {
    const message = (await response.text()).trim() || '导出失败，请稍后重试';
    throw new ApiError(message, response.status, message);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = parseDownloadName(response.headers.get('content-disposition'));
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
