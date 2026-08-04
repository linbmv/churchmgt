import type {
  ContactDetailResponseDto,
  ContactListQueryDto,
  ContactListResponseDto,
  ContactRevealField,
  ContactRevealResponseDto,
  CreateContactRequestDto,
  GroupTreeNodeDto,
  UpdateContactRequestDto,
} from '@pacams/shared';

import { apiClient } from '@/api/client';

function buildContactQuery(query: ContactListQueryDto): string {
  const params = new URLSearchParams();

  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.group) params.set('group', query.group);
  if (query.type) params.set('type', query.type);
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));

  const search = params.toString();
  return search ? `/contacts?${search}` : '/contacts';
}

async function listContacts(query: ContactListQueryDto = {}): Promise<ContactListResponseDto> {
  return apiClient.get<ContactListResponseDto>(buildContactQuery(query));
}

async function listAllContacts(
  query: ContactListQueryDto = {},
  limit = 500,
): Promise<ContactListResponseDto> {
  const boundedLimit = Math.min(500, Math.max(1, Math.trunc(limit)));
  const apiPageSize = Math.min(100, boundedLimit);
  const firstPage = await listContacts({
    ...query,
    page: 1,
    pageSize: apiPageSize,
  });
  const pagesToLoad = Math.min(
    firstPage.pagination.totalPages,
    Math.ceil(boundedLimit / apiPageSize),
  );
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, pagesToLoad - 1) }, (_, index) =>
      listContacts({
        ...query,
        page: index + 2,
        pageSize: apiPageSize,
      }),
    ),
  );
  const items = [firstPage, ...remainingPages]
    .flatMap((response) => response.items)
    .slice(0, boundedLimit);

  return {
    items,
    pagination: {
      page: 1,
      pageSize: boundedLimit,
      total: firstPage.pagination.total,
      totalPages: Math.ceil(firstPage.pagination.total / boundedLimit),
    },
  };
}

async function listGroups(): Promise<GroupTreeNodeDto[]> {
  const response = await apiClient.get<GroupTreeNodeDto[] | { items: GroupTreeNodeDto[] }>(
    '/groups',
  );
  return Array.isArray(response) ? response : response.items;
}

export const contactsApi = {
  list: listContacts,
  listAll: listAllContacts,
  get(id: string): Promise<ContactDetailResponseDto> {
    return apiClient.get<ContactDetailResponseDto>(`/contacts/${encodeURIComponent(id)}`);
  },
  create(input: CreateContactRequestDto): Promise<ContactDetailResponseDto> {
    return apiClient.post<ContactDetailResponseDto>('/contacts', input);
  },
  update(id: string, input: UpdateContactRequestDto): Promise<ContactDetailResponseDto> {
    return apiClient.patch<ContactDetailResponseDto>(`/contacts/${encodeURIComponent(id)}`, input);
  },
  remove(id: string): Promise<void> {
    return apiClient.delete<void>(`/contacts/${encodeURIComponent(id)}`);
  },
  reveal(id: string, field: ContactRevealField): Promise<ContactRevealResponseDto> {
    return apiClient.post<ContactRevealResponseDto>(`/contacts/${encodeURIComponent(id)}/reveal`, {
      field,
    });
  },
  listGroups,
};

export function useContactsApi() {
  return contactsApi;
}
