import type {
  CreateRelationshipRequestDto,
  CreateRelationshipResponseDto,
  FamilyGraphDto,
  FamilyViewDto,
  PersonRelationship,
  UUID,
} from '@pacams/shared';

export interface DeleteRelationshipResponse {
  removedRelationships: PersonRelationship[];
}

export interface FamilyService {
  getFamily(personId: UUID): Promise<FamilyViewDto>;
  createRelationship(input: CreateRelationshipRequestDto): Promise<CreateRelationshipResponseDto>;
  deleteRelationship(id: UUID, confirm: boolean): Promise<DeleteRelationshipResponse>;
  getGraph(personId: UUID): Promise<FamilyGraphDto>;
}
