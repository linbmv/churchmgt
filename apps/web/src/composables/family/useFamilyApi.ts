import type {
  ContactListResponseDto,
  CreateRelationshipRequestDto,
  CreateRelationshipResponseDto,
  FamilyGraphDto,
  FamilyViewDto,
  PersonRelationship,
  SpouseConflictWarningResponseDto,
  UUID,
} from '@pacams/shared';
import { RelationshipConflictCode } from '@pacams/shared';

import { apiClient, ApiError } from '@/api/client';

export interface DeleteRelationshipResponse {
  removedRelationships: PersonRelationship[];
}

export function isSpouseConflictError(
  error: unknown,
): error is ApiError & { data: SpouseConflictWarningResponseDto } {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  if (!error.data || typeof error.data !== 'object') return false;

  const data = error.data as Partial<SpouseConflictWarningResponseDto>;
  return (
    data.code === RelationshipConflictCode.SpouseExists &&
    typeof data.personId === 'string' &&
    typeof data.existingSpouse?.id === 'string' &&
    typeof data.existingSpouse.displayName === 'string'
  );
}

export const familyApi = {
  getFamily(personId: UUID): Promise<FamilyViewDto> {
    return apiClient.get<FamilyViewDto>(`/contacts/${encodeURIComponent(personId)}/family`);
  },
  getGraph(personId: UUID): Promise<FamilyGraphDto> {
    const params = new URLSearchParams({ person: personId });
    return apiClient.get<FamilyGraphDto>(`/families/graph?${params.toString()}`);
  },
  searchContacts(query: string): Promise<ContactListResponseDto> {
    const params = new URLSearchParams({ page: '1', pageSize: '50' });
    if (query.trim()) params.set('q', query.trim());
    return apiClient.get<ContactListResponseDto>(`/contacts?${params.toString()}`);
  },
  createRelationship(input: CreateRelationshipRequestDto): Promise<CreateRelationshipResponseDto> {
    return apiClient.post<CreateRelationshipResponseDto>('/relationships', input, {
      showError: false,
    });
  },
  deleteRelationship(relationshipId: UUID): Promise<DeleteRelationshipResponse> {
    return apiClient.delete<DeleteRelationshipResponse>(
      `/relationships/${encodeURIComponent(relationshipId)}`,
      { body: { confirm: true } },
    );
  },
};

export function useFamilyApi() {
  return familyApi;
}
